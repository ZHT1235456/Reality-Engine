# 程序接口

全部核心模块均为相对路径 ES 模块，Node 24 可直接载入 .ts。公开类型即源码中的 export 声明。

```ts
import {World} from './src/dynamics/world.ts'
import {sphere,plane} from './src/geometry/shapes.ts'
const w = new World({gravity:[0,-9.81,0]})
w.add({id:'floor',mass:0,shape:plane(),surface:{restitution:1}})
const ball = w.add({id:'ball',mass:1,shape:sphere(.16),p:[0,2.16,0],surface:{restitution:.8}})
for(let i=0;i<288;i++){
  w.step(1/240)
  for(const e of w.events) if(e.impact) console.log(e.time,e.before,e.after)
}
console.log(ball.p,w.diagnostics())
```

- BodySpec 使用唯一 id，mass 为 0 表示固定体。box 接受全边长。复合几何通过 collider(shape,offset,tag,q) 指定相对质心的位置与姿态，并显式提供体轴惯性。World.add 复制配置。
- applyForce(F, worldPoint?)、applyTorque(τ) 累积至下一个 step 结束。impulse(J,worldPoint?) 立即更新动量。world/local 变换点坐标。Body.v、w 均在世界系。a、alpha 为整个步长上含冲量的速度差商。
- World.step(dt,substeps=1) 以秒推进，events 只保存本外步。jn 是 N·s，jt 是世界切向冲量，before 和 after 是 B 相对 A 的法向速度。duration=0 代表瞬时冲击。World.save/restore 适用于相同拓扑和外部配置。
- Lab(getExperiment(id),params,hz) 封装执行器与读数。step() 推进一步，read() 读通道，frame() 取真值，act(id,arg) 记录输入。Lab.restore(def,recipe) 从头重演。添加实验需实现 Experiment 并注册到 src/experiments/catalog.ts。所有随机输入应使用显式种子。
- csv、bodyCsv、json、vtk 在 src/experiments/io.ts 中接受 Frame 数组或单帧。可用 scripts/sim.ts 作为调用样例。

## 材料和多体

material(id) 返回典型物性，property(id,key) 严格要求可用标量。Assembly.group 创建父坐标下的局部位姿，add 插入有唯一名称的零件，build 导出 AssemblyModel，bodyFromAssembly 输入的是设计原点的世界位姿。部件 mass 为 0 时只绘制。plate 以 XZ 轮廓沿 Y 挤出，tube 以 Y 为轴。

Connection(a,b,{type,anchor,axis,...}) 的 anchor 和 axis 初始化为世界量，然后存为局部量。将对象加入 World.constraints。Gear 的间隙历史需在每步后调用 advance(dt)。Tree.links 采用局部轴、父系平移和静止相对四元数。inverse(q,qd,qdd,f) 返回广义力，forward(q,qd,tau,f) 返回广义加速度。示例见 tests/multibody.ts。
