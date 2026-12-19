import {testFleetCoupling,testFleetRecord} from '../tests/fleet.ts'
import {mkdirSync,writeFileSync} from 'node:fs'
import {results,passed} from '../tests/harness.ts'
import {testSalt,testDecks,testApron,testFieldEntries} from '../tests/field-trials.ts'
import {testRigid} from '../tests/rigid.ts'
import {testTennis} from '../tests/tennis.ts'
import {testContact} from '../tests/contact.ts'
import {testMultibody} from '../tests/multibody.ts'
import {testFlight} from '../tests/flight.ts'
import {testStructures} from '../tests/structures.ts'
import {testDamage} from '../tests/damage.ts'
import {testSoft} from '../tests/soft.ts'
import {testPoints} from '../tests/material-points.ts'
import {testRobotAssembly} from '../tests/robot-assembly.ts'
import {testLegged} from '../tests/legged.ts'
import {testSand} from '../tests/sand.ts'
import {testDunes} from '../tests/dunes.ts'
import {testVehicle} from '../tests/vehicle.ts'
import {testLiquid} from '../tests/liquid.ts'
import {testSPH} from '../tests/sph.ts'
import {testMixture} from '../tests/mixture.ts'
import {testTank} from '../tests/tank.ts'
import {testHydro} from '../tests/hydro.ts'
import {testCoastal} from '../tests/coastal.ts'
import {testMarine} from '../tests/marine.ts'
import {testResistance} from '../tests/wave-drag.ts'
import {testPotential} from '../tests/potential.ts'
import {testAir,testOptics} from '../tests/optics.ts'
import {testEstimation} from '../tests/estimation.ts'
import {testSurvey} from '../tests/survey.ts'
import {testSonar} from '../tests/sonar.ts'
import {testWater} from '../tests/water.ts'
import {testManeuver} from '../tests/maneuver.ts'
import {testRegistration} from '../tests/registration.ts'
import {testOdometry} from '../tests/odometry.ts'
import {testMap,testTrail} from '../tests/trail.ts'
import {testAbsorber} from '../tests/absorber.ts'
import {testSpin} from '../tests/spin.ts'
import {testSpectra} from '../tests/spectrum.ts'
import {testEnergy} from '../tests/energy.ts'
import {testHeat} from '../tests/heat.ts'
import {testAerial} from '../tests/aerial.ts'
import {testInertial} from '../tests/inertial.ts'
import {testExchange} from '../tests/exchange.ts'
import {testWorkcell} from '../tests/workcell.ts'
import {testKernels} from '../tests/kernels.ts'
import {testInstances} from '../tests/instances.ts'
import {testProfile} from '../tests/profile.ts'
import {testShutter} from '../tests/shutter.ts'
import {testCameraCalibration} from '../tests/calibration.ts'
import {testFieldAssets} from '../tests/field-assets.ts'
import {testOffshore} from '../tests/offshore.ts'
import {testRadiance} from '../tests/radiance.ts'
import {testTracing} from '../tests/tracing.ts'
import {testLight} from '../tests/light.ts'
import {testLens} from '../tests/lens.ts'
import {testPolySweep} from '../tests/polysweep.ts'
import {testSweep} from '../tests/sweep.ts'
import {testImpacts} from '../tests/impacts.ts'
import {testSections} from '../tests/sections.ts'
import {testFit} from '../tests/fit.ts'
import {testSurface} from '../tests/surface.ts'
import {testOutput} from '../tests/output.ts'
import {testCapwave,testWaveMesh} from '../tests/capwave.ts'
import {testMeniscus,testMeniscusMesh} from '../tests/meniscus.ts'
import {testRecovery} from '../tests/recovery.ts'
import {testOperations} from '../tests/operations.ts'
const stages=[()=>{testRigid();testContact();testPolySweep();testTennis()},testMultibody,()=>{testFlight();testApron()},()=>{testStructures();testDamage();testSoft();testPoints()},()=>{testVehicle();testSand();testSalt()},()=>{testRobotAssembly();testLegged();testDecks()},()=>{testLiquid();testSPH();testTank();testMixture();testMeniscus();testCapwave();testHydro();testResistance();testPotential();testMarine();testCoastal();testFleetCoupling()},()=>{testAir();testOptics();testEstimation();testSurvey();testInertial();testAerial();testHeat();testEnergy();testSpectra();testSpin();testAbsorber();testOdometry();testMap();testTrail();testRegistration();testWater();testManeuver();testSonar()},async()=>{testSurface();testFit();testSections();testMeniscusMesh();testWaveMesh();testImpacts();testSweep();testLens();testLight();testTracing();testRadiance();testOffshore();testCameraCalibration();testShutter();testProfile();testInstances();testFieldAssets();testFieldEntries();testDunes();testFleetRecord();testKernels();testWorkcell();await testExchange();await testOutput()},()=>{testOperations();testRecovery()}]
const recovery=process.argv[2]==='recovery'
const fields=process.argv[2]==='field'
const selected=fields||recovery?0:Number(process.argv[2]??0)
if(selected&& !stages[selected-1])throw Error('Unknown stage')
if(recovery)testRecovery()
else if(fields){testApron();testDecks();testSalt();testFieldEntries()}
else for(const [i,s] of stages.entries())if(!selected||i===selected-1)await s()
const done=results.filter(passed).length
mkdirSync(recovery?'reports/recovery':'reports',{recursive:true})
const out='reports/'+(recovery?'recovery/unit':fields?'field-trials':selected?'stage-'+selected:'validation')
writeFileSync(out+'.json',JSON.stringify({timestamp:new Date().toISOString(),node:process.version,passed:done,count:results.length,results},null,2)+'\n')
const fmt=(v:number)=>Number(v.toPrecision(7)).toString()
const lines=['# Reality Engine 数值验收','',''+done+' / '+results.length+' 组通过。'+process.version+' · '+process.platform+' '+process.arch+' · '+new Date().toISOString(),'','每项比较均按上限判定。未带单位的误差为比值或无量纲量。解析对照通过不代表实物已标定。']
for(const r of results){
 lines.push('','## '+(passed(r)?'通过':'失败')+' · '+r.stage+' · '+r.title,'')
 if(r.error)lines.push(r.error)
 lines.push('| 测量项 | 测得 | 上限 | 单位 | 结果 |','|---|---:|---:|---|---|')
 for(const m of r.checks)lines.push('| '+[m.name,fmt(m.value),fmt(m.limit),m.unit,m.pass?'通过':'失败'].join(' | ')+' |')
}
writeFileSync(out+'.md',lines.join('\n')+'\n')
console.log(done+'/'+results.length+' passed. '+out+'.md')
if(done!==results.length)process.exitCode=1
