import {Session} from './session.ts'
import type {Request} from './stream.ts'
const session=new Session()
self.onmessage=({data}:MessageEvent<Request>)=>self.postMessage(session.respond(data))
