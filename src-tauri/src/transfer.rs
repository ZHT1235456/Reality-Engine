//! The webview can write one user-selected file, never a supplied path.
//! A failed transfer leaves a previous file intact. Dropping the staging
//! file removes it. Header = (job, chunk sequence) as two u32 LE values.
use std::{
    ffi::OsStr,
    io::Write,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU32, Ordering},
        Mutex, MutexGuard,
    },
};
use tempfile::NamedTempFile;

const MAX_CHUNK: usize = 1024 * 1024;
type Status<T> = Result<T, String>;

pub fn extension(name: &str) -> Status<&str> {
    if name.is_empty()
        || name.len() > 160
        || name.starts_with('.')
        || name.contains("..")
        || !name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
    {
        return Err("无效的导出文件名".into());
    }
    match name.rsplit_once('.') {
        Some((
            _,
            ext @ ("csv" | "json" | "vtk" | "ply" | "ppm" | "pgm" | "obj" | "stl" | "gltf" | "glb"
            | "urdf" | "xml" | "zip" | "reality" | "png" | "exr" | "webp" | "vtu" | "vtp"
            | "pvd"),
        )) => Ok(ext),
        _ => Err("不支持的导出格式".into()),
    }
}

#[derive(Default)]
pub struct Transfers {
    current: Mutex<Option<Transfer>>,
    counter: AtomicU32,
}
struct Transfer {
    id: u32,
    count: u32,
    bytes: u64,
    target: PathBuf,
    tmp: NamedTempFile,
}

impl Transfers {
    fn lock(&self) -> Status<MutexGuard<'_, Option<Transfer>>> {
        self.current.lock().map_err(|_| "文件写入状态无效".into())
    }
    pub fn begin(&self, target: &Path, ext: &str) -> Status<u32> {
        if !target
            .extension()
            .and_then(OsStr::to_str)
            .is_some_and(|s| s.eq_ignore_ascii_case(ext))
        {
            return Err(format!("文件扩展名应为 .{ext}"));
        }
        let mut guard = self.lock()?;
        if guard.is_some() {
            return Err("已有导出任务在运行".into());
        }
        let parent = target.parent().ok_or("无法定位保存目录")?;
        let tmp = NamedTempFile::new_in(parent).map_err(|e| e.to_string())?;
        let id = self.counter.fetch_add(1, Ordering::Relaxed).wrapping_add(1);
        *guard = Some(Transfer {
            id,
            count: 0,
            bytes: 0,
            target: target.to_path_buf(),
            tmp,
        });
        Ok(id)
    }
    pub fn push(&self, buf: &[u8]) -> Status<()> {
        if buf.len() <= 8 || buf.len() > MAX_CHUNK + 8 {
            return Err("数据块长度错误".into());
        }
        let id = u32::from_le_bytes(buf[0..4].try_into().unwrap());
        let seq = u32::from_le_bytes(buf[4..8].try_into().unwrap());
        let mut guard = self.lock()?;
        let item = guard.as_mut().ok_or("没有正在写入的文件")?;
        if item.id != id || item.count != seq {
            return Err("数据块序号不一致".into());
        }
        let n = buf.len() - 8;
        if let Err(e) = item.tmp.write_all(&buf[8..]) {
            guard.take();
            return Err(e.to_string());
        }
        item.count += 1;
        item.bytes += n as u64;
        Ok(())
    }
    pub fn finish(&self, id: u32, commit: bool, count: u32, bytes: u64) -> Status<()> {
        let mut guard = self.lock()?;
        if guard.as_ref().map(|x| x.id) != Some(id) {
            return Err("导出任务不存在".into());
        }
        let item = guard.take().unwrap();
        if !commit {
            return Ok(());
        }
        if item.count != count || item.bytes != bytes || count == 0 {
            return Err("导出长度检查失败".into());
        }
        item.tmp.as_file().sync_all().map_err(|e| e.to_string())?;
        item.tmp
            .persist(&item.target)
            .map_err(|e| e.error.to_string())?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    fn packet(id: u32, seq: u32, p: &[u8]) -> Vec<u8> {
        [&id.to_le_bytes()[..], &seq.to_le_bytes()[..], p].concat()
    }
    #[test]
    fn valid_name() {
        for bad in [
            "",
            "file",
            "data.exe",
            ".json",
            "a.txt.exe",
            "a:attack.json",
            "..\\b.glb",
            "a/b.json",
        ] {
            assert!(extension(bad).is_err());
        }
        assert_eq!(extension("Reality-769.glb").unwrap(), "glb");
        assert_eq!(extension("Reality-37.exr").unwrap(), "exr");
    }
    #[test]
    fn stream_and_commit() {
        let folder = tempfile::tempdir().unwrap();
        let dest = folder.path().join("测试.glb");
        let t = Transfers::default();
        assert!(t.begin(&dest, "csv").is_err());
        let id = t.begin(&dest, "glb").unwrap();
        assert!(t.begin(&dest, "glb").is_err());
        assert!(t.push(&[0; 7]).is_err());
        assert!(t.push(&packet(id, 0, &vec![1; MAX_CHUNK + 1])).is_err());
        assert!(t.push(&packet(id + 1, 0, &[0])).is_err());
        let a = vec![0xff; MAX_CHUNK];
        let b = "数据⤴".as_bytes();
        t.push(&packet(id, 0, &a)).unwrap();
        assert!(!dest.exists());
        assert!(t.push(&packet(id, 0, b)).is_err());
        t.push(&packet(id, 1, b)).unwrap();
        assert!(t.finish(id + 1, false, 0, 0).is_err());
        t.finish(id, true, 2, (a.len() + b.len()) as u64).unwrap();
        assert_eq!(fs::read(&dest).unwrap(), [&a[..], b].concat());
    }
    #[test]
    fn incomplete_exports_preserve_existing_content() {
        let folder = tempfile::tempdir().unwrap();
        let dest = folder.path().join("曲线.JSON");
        fs::write(&dest, b"previous").unwrap();
        let t = Transfers::default();
        for valid in [false, true] {
            let id = t.begin(&dest, "json").unwrap();
            t.push(&packet(id, 0, b"revised")).unwrap();
            assert_eq!(t.finish(id, valid, 1, 8).is_err(), valid);
            assert_eq!(fs::read(&dest).unwrap(), b"previous");
            assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 1);
        }
        let id = t.begin(&dest, "json").unwrap();
        t.push(&packet(id, 0, b"revised")).unwrap();
        t.finish(id, true, 1, 7).unwrap();
        assert_eq!(fs::read(&dest).unwrap(), b"revised");
    }
}
