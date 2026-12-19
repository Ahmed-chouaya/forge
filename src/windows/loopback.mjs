import { run } from "@microsoft/mxc-sdk/v1";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";

const folder = mkdtempSync(join(tmpdir(), "serve-"));
const script = join(folder, "server.cjs");
writeFileSync(script, `
const net = require("node:net");
const server = net.createServer(s => s.end("ok")).listen(0, "127.0.0.1", () => {
  net.connect(server.address().port,"127.0.0.1").on("data", d=>console.log("inside",d.toString())).on("error",e=>console.log("inside",e.code)).on("close",()=>server.close());
  net.connect(+process.argv[2],"127.0.0.1").on("data", d=>console.log("host",d.toString())).on("error",e=>console.log("host",e.code));
});
`);
const guard = createServer(s => s.end("open"));
const proxy = createServer(s => s.end());
for(const s of [guard,proxy]) await new Promise(done=>s.listen(0,"127.0.0.1",done));
try {
  for(const [label, network] of Object.entries({
    proxy:{egress:{default:"deny"},ingress:{default:"allow",hostLoopback:"allow"},runtimeConfig:{networkProxy:"http://127.0.0.1:"+proxy.address().port}},
    private:{egress:{default:"deny"},ingress:{default:"allow",hostLoopback:"deny"}},
    closed:{egress:{default:"deny"},ingress:{default:"deny",hostLoopback:"deny"}},
    local:{egress:{default:"deny"},ingress:{default:"allow",hostLoopback:"allow"}},
  })) {
    const result = await run({command:'"'+process.execPath+'" "'+script+'" '+guard.address().port,workingDirectory:folder,
      containment:{type:"processcontainer"},network,timeoutMs:5000,ui:{disable:false,clipboard:"none",allowInputInjection:false},
      filesystem:{readwritePaths:[folder],readonlyPaths:[dirname(process.execPath)]}});
    console.log(label,result.exitCode,result.stdout.trim().replaceAll("\n"," "),result.stderr.slice(0,120));
  }
} finally {
  guard.close(); proxy.close();
  rmSync(folder,{recursive:true,force:true,maxRetries:5});
}
