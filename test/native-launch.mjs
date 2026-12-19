import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {createServer} from "node:net";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const servers=[createServer(s=>s.end()),createServer(s=>s.end())];
const temp = mkdtempSync(join(tmpdir(), "forge-test-"));
try {
  const cwd = join(temp, "repo");
  mkdirSync(cwd);
  const file = join(temp, "request");
  const fence = { overlay: [], read: [], write: [cwd], mask: [], lock: [], unlock: [], host_ports: [], inbound_port: null, agent: true, opencode: null };
  for (const server of servers) await new Promise(done => server.listen(0,"127.0.0.1",done));
  const [allowed,blocked]=servers.map(server=>server.address().port);
  fence.host_ports.push(allowed);
  const args = ["-e", "require('fs').writeFileSync('example.txt','test');console.log('native agent process started')"];
  writeFileSync(file, JSON.stringify({ program: process.execPath, args, cwd, fence, vars: [], engine: process.execPath, forge: join(temp,"data") }));
  args[2] += "; const net=require('net');net.connect("+allowed+",'127.0.0.1').on('connect',()=>console.log('allowed')).on('error',e=>{console.log('approved port failed',e.code);process.exitCode=2});net.connect("+blocked+",'127.0.0.1').on('connect',()=>{console.log('UNEXPECTED CONNECT');process.exitCode=3}).on('error',e=>console.log('denied',e.code));";
  writeFileSync(file, JSON.stringify({ program: process.execPath, args, cwd, fence, vars: [], engine: process.execPath, forge: join(temp,"data") }));
  const {stdout}=await promisify(execFile)(process.execPath, [resolve("src/native-fence.ts"), file], { cwd, timeout: 30000 });
  console.log(stdout);
} finally {
  servers.forEach(s=>s.close());
  rmSync(temp, { recursive: true, force: true, maxRetries: 4 });
}
