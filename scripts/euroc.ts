import {writeFileSync} from 'node:fs'
import {loadInertial,studyInertial} from '../reference/mocap.ts'

const {calibration:c,runs,settings:d,study}=loadInertial()
const expected=[d.training,...d.validation,d.retest.extra]
if(JSON.stringify(runs.map(r=>r.name))!==JSON.stringify(expected))throw Error('Prepare data with python reference/mocap.py --extra')
const baseline=runs.map(r=>studyInertial(r,c,d))
const review=study.map(s=>{
 const r=s.aligned
 const result={name:r.name,sync:s.clock,fixed:studyInertial(s.fixed,c,d),aligned:studyInertial(r,c,d),
  reception:studyInertial(r,c,d,'arrival'),instant:studyInertial(r,c,d,'ideal')}
 if(result.fixed.marker.n!==result.aligned.marker.n||result.aligned.stale||result.aligned.marker.n<6000)throw Error('Inconsistent evaluation intervals')
 console.log(result.name,result.sync.offset,result.fixed.marker.rmse,result.aligned.marker.rmse,result.aligned.orientationDeg.rmse)
 return result
})
const format=(x:number,dec=3)=>x.toFixed(dec),mm=(x:number)=>x>=100?x.toExponential(3):format(x*1000,2)
const row=(items:(number|string)[])=>'| '+items.join(' | ')+' |'
const status=(name:string)=>name===d.training?'开发':name===d.retest.extra?'新增留出':'初次留出'
const doc=['# 飞行惯性导航 · EuRoC 动捕检验','',
 '使用 Michael Burri 等公开的 [EuRoC MAV](https://projects.asl.ethz.ch/datasets/euroc-mav/) 数据，来自 [ETH Zürich 研究数据存档](https://doi.org/10.3929/ethz-b-000690084)。采用 200 Hz 原始 IMU 和独立 Vicon 跟踪器的原始位姿。组装时以 sensor.yaml 的 T_BS 为外参，将轨迹从跟踪点转换到 IMU，输给估计器的稀疏位置观测仍是跟踪点。未使用同序列的批处理融合参考求解。数据授权页列为允许非商业使用，原始数据只放在本地研究缓存，不随程序和代码分发。','',
 '## 首次方案','',
 '先在 V1_02_medium 使用陀螺积分和光学相对旋转估算全序列时钟差。取陀螺残差中位数为初始偏置。比力以两次 250 ms 移动平均构造三角核，对照位置二阶差分，以稳健最小二乘求加计偏置。训练得到的时差 '+format(1000*c.offset,4)+' ms 及偏置固定后用于首轮留出。重力 [0, 0, −9.80665] m/s²，坐标系沿用数据集。没有事后空间相似变换。','',
 '从两套时钟都有效后约 1 s 的第一帧初始化姿态和位置，前 100 ms 的位置线性拟合给速度初值。此后每 '+d.stride+' 帧只输入一个三维位置，附加 '+d.fixedLatency*1000+' ms 延迟并在下一个 Vicon 时标交付。全部输入位置帧排除出误差样本。姿态不再更新真值，只以惯性积分和位置残差间接修正。在预留帧上统计跟踪点位置欧氏误差、机体姿态最短旋转角。','',
 '| 数据 | 用途 | 帧 | 时长 s | 位置 MAE m | RMSE m | 最大 m | 姿态 RMSE ° | 拒绝 / 交付 |',
 '|---|---|---:|---:|---:|---:|---:|---:|---:|',
 ...baseline.map(r=>row([r.name,status(r.name),r.marker.n,format(r.duration,1),format(r.marker.mae,5),format(r.marker.rmse,5),format(r.marker.max,5),format(r.orientationDeg.rmse),r.rejected+' / '+r.updates])),'',
 '## 发现时钟问题后的复测','',
 '固定时差在 V2 的留出中失效。下表是针对失败修改同步方案后的成对分析。前五段已用于开发或调查，不能再充当新协议的盲测。V1_01_easy 为冻结复测协议后新增的序列。','',
 '在每段前 '+d.retest.priorWindow+' s 内交叉对照 90 ms 窗口的惯性和动捕角速度，去均值后在 ±'+d.retest.delaySearchMax+' s 上先搜索再有界细化。使用 t_IMU = t_Vicon − 偏移。此后在 '+d.retest.exclude+' s 位置重新初始化，两种时钟假设使用相同的动捕索引，双方尾端预留 450 ms。重启时刻与首次方案有别。控制组仍取训练时差，在错误时标初始化后可能拒绝大部分后续更新，表内保留了发散值。','',
 '| 数据 | 偏移 ms | 角速率残差 rad/s | 控制组 RMSE m | 控制组拒绝 | 分段对时 RMSE mm | P95 mm | 最大 mm | 机体 RMSE mm | 姿态 RMSE ° | 拒绝 / 交付 |',
 '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
 ...review.map(({name,sync,fixed,aligned:r})=>row([name,format(1000*sync.offset),format(sync.fit,4),format(fixed.marker.rmse,5),fixed.rejected,mm(r.marker.rmse),mm(r.marker.p95),mm(r.marker.max),mm(r.body.rmse),format(r.orientationDeg.rmse),r.rejected+' / '+r.updates])),'',
 '## 同一评估区间的因果对照','',
 '跟踪点 RMSE。匀速基线以最近两次已交付的点外推，第二次交付前使用初始化速度。到达时刻组把接收时标误当采样时标。零延迟组保留相同的 1/'+d.stride+' 位置密度。未辅助惯导只使用初值与 IMU。','',
 '| 数据 | 帧 | 保持末点 mm | 匀速外推 mm | 到达时刻 mm | 时标回算 mm | 零延迟 mm | 纯惯导前 2 s m | 纯惯导全程 m |',
 '|---|---:|---:|---:|---:|---:|---:|---:|---:|',
 ...review.map(({name,aligned:r,reception:a,instant:b})=>row([name,r.marker.n,mm(r.held.rmse),mm(r.constant.rmse),mm(a.marker.rmse),mm(r.marker.rmse),mm(b.marker.rmse),format(r.firstTwo.rmse,4),format(r.unassisted.rmse,1)])),'',
 '跟踪器低频位置与其间留出帧仍来自同一套设备。运动捕捉噪声、同步误差和外参残差仍在比较中。时差估计要求预备段有足够的角运动。以上只评估固定采样与延迟策略下的估计器，不能推论纯惯性独立导航精度、Q-470 真实传感器精度、视觉里程计或实机闭环性能。','',
 '## 复算','',
 '在仓库根目录运行 `python reference/mocap.py --extra`、`node scripts/euroc.ts`。取数器从归档按区间读取相应 CSV 与标定表，用 ZIP CRC 检查提取内容。若存档不再支持区间读取，可将原版已解压的 mav0 放入 `.local/euroc/<序列名>/`。偏置、协议、每秒误差、各输入文件 SHA256 见 [结果 JSON](euroc.json) 和 [协议文件](../data/imu-protocol.json)。','']
writeFileSync('reports/euroc.md',doc.join('\n'))
writeFileSync('reports/euroc.json',JSON.stringify({node:process.version,calibration:c,settings:d,runs,baseline,review},null,2)+'\n')
