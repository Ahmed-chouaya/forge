"""Builds vision.html: how forge looks as a software company. Run: python3 build.py"""
import os

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.join(HERE, "..", "pyre-v2-screens", "mockups")
CSS = open(os.path.join(BASE, "_base.css")).read()
JS = open(os.path.join(BASE, "_base.js")).read()

EXTRA = """
.gap8{gap:8px}
.doc{max-width:1320px;margin:0 auto;padding:40px 24px 80px;display:flex;flex-direction:column;gap:56px}
.doc section{display:flex;flex-direction:column;gap:16px}
.lead{max-width:76ch;color:var(--ink)}
.lead p+p{margin-top:8px}
.frame{border:1px solid var(--line2);height:760px;overflow:hidden;background:var(--bg)}
.frame .app{height:100%}
.phones{display:flex;gap:24px;flex-wrap:wrap}
.phone{width:390px;height:780px;border:1px solid var(--line2);overflow:hidden;display:flex;flex-direction:column;background:var(--bg)}
.phone .top{height:48px;border-bottom:1px solid var(--line);display:flex;align-items:center;justify-content:space-between;padding:0 16px;flex:none}
.phone .body{flex:1;overflow:hidden;padding:16px;display:flex;flex-direction:column;gap:12px}
.phone .bar{height:56px;border-top:1px solid var(--line);display:grid;grid-template-columns:repeat(4,1fr);flex:none}
.phone .bar a{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;font-size:11px;color:var(--muted)}
.phone .bar a.on{color:var(--ink);box-shadow:inset 0 2px 0 var(--flame)}
.grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.grid4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.box{border:1px solid var(--line);background:var(--s1);padding:12px 14px;display:flex;flex-direction:column;gap:6px;min-width:0}
.box.hi{border-color:var(--ember);background:rgba(218,58,0,.06)}
.box.sp{border-color:rgba(255,176,46,.5)}
.box.ok{border-color:rgba(143,209,106,.45)}
.box h3{font-family:Silkscreen,monospace;font-size:11px;text-transform:uppercase;font-weight:400}
.vline{width:1px;height:20px;background:var(--line2);margin:0 auto}
.flow{display:flex;align-items:stretch;flex-wrap:wrap;row-gap:10px}
.flow .step{border:1px solid var(--line);background:var(--s1);padding:10px 12px;min-width:176px;max-width:200px;display:flex;flex-direction:column;gap:4px;flex:none}
.flow .step.you{border-color:rgba(255,176,46,.6)}
.flow .step.gate{border-color:var(--ember);background:rgba(218,58,0,.07)}
.flow .arr{flex:none;width:28px;display:flex;align-items:center;justify-content:center;color:var(--line2)}
.flow .arr::before{content:"";display:block;width:16px;height:1px;background:var(--line2)}
.flow .arr::after{content:"";border-left:5px solid var(--line2);border-top:4px solid transparent;border-bottom:4px solid transparent}
.who{font-size:11px;color:var(--spark)}
.key{display:flex;gap:16px;flex-wrap:wrap;font-size:11px;color:var(--muted)}
.key span{display:inline-flex;align-items:center;gap:6px}.key i{width:12px;height:12px;border:1px solid var(--line);display:inline-block}
.dept{display:flex;flex-direction:column;gap:8px;border:1px solid var(--line);background:var(--s1);padding:14px}
.dept .row.between{align-items:flex-start}
.feed{display:flex;flex-direction:column}
.feed .it{display:grid;grid-template-columns:52px 16px minmax(0,1fr) auto;gap:10px;align-items:center;padding:9px 0;border-bottom:1px solid var(--line)}
.feed .it:last-child{border-bottom:0}
.pipe{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:8px}
.pipe .colh{display:flex;justify-content:space-between;padding:6px 8px;border-bottom:1px solid var(--line)}
.card{border:1px solid var(--line);background:var(--s1);padding:8px 10px;display:flex;flex-direction:column;gap:4px;font-size:12px}
.card.live{border-color:var(--ember)}
.screen{position:relative;border:1px solid var(--line);background:#f4f1ea;color:#222;height:300px;font-family:system-ui,sans-serif;font-size:12px}
.cursor{position:absolute;width:14px;height:14px;border:2px solid var(--flame);transform:rotate(45deg)}
.toc{display:flex;gap:8px;flex-wrap:wrap}
.toc a{border:1px solid var(--line);padding:4px 10px;color:var(--muted);font-size:11px}
@media (max-width:900px){.grid2,.grid3,.grid4,.pipe{grid-template-columns:1fr}}
"""


def gl(state):
    return f'<span class="gl" data-s="{state}"></span>'


def side(active):
    def link(key, label, state=None, count=""):
        g = gl(state) if state else ""
        c = f'<span class="count">{count}</span>' if count else ""
        return f'<a href="#" class="{"on" if key == active else ""}">{g}<span class="grow trunc">{label}</span>{c}</a>'

    return f'''<aside class="side">
<div class="brand"><canvas class="mark" style="width:18px;height:18px"></canvas>Forge</div>
<nav class="nav">{link("hq", "Headquarters")}{link("chief", "Chief of staff", "thinking")}{link("inbox", "Needs you", "waiting", "2")}</nav>
<nav class="nav"><span class="label" style="padding:0 10px 6px">Departments</span>
{link("product", "Product and research", "researching")}{link("eng", "Engineering", "building")}{link("quality", "Quality", "verifying")}{link("release", "Release and operations", "building")}{link("maint", "Maintenance", "idle")}{link("support", "Support and intake", "idle")}</nav>
<nav class="nav"><span class="label" style="padding:0 10px 6px">Projects</span>
{link("systms", "Systms", "building")}{link("spf", "sponsypal", "verifying")}{link("forge", "forge", "idle")}</nav>
<div class="col" style="margin-top:auto;gap:10px">
 <div class="col" style="gap:6px;padding:0 10px"><div class="row between"><span class="mut">Claude week</span><span>38% of 50%</span></div><div class="meter"><i style="width:76%"></i></div></div>
 <nav class="nav">{link("company", "Company settings")}</nav>
</div></aside>'''


def frame(active, body):
    return f'<div class="frame"><div class="app">{side(active)}<main class="main"><div class="page">{body}</div></main></div></div>'


def flow(steps):
    out = []
    for i, (cls, who, title, note) in enumerate(steps):
        if i:
            out.append('<div class="arr"></div>')
        out.append(f'<div class="step {cls}"><span class="who">{who}</span><span class="b">{title}</span><span class="t11 mut">{note}</span></div>')
    return '<div class="flow">' + "".join(out) + "</div>"


# ---------------------------------------------------------------- sections

understanding = """
<section id="understand">
<span class="label sp">1. What I understand</span>
<h1 class="disp t48">Forge is a software company</h1>
<div class="lead">
<p>Forge is not a tool you operate. It is a company that builds and ships software for you, around the clock, on your machine
or a server. You are the owner. You talk to one person, the chief of staff (the orchestrator). The chief of staff runs
departments, the departments run teams of agents, and the teams build, check, ship and maintain your products.</p>
<p>You read short reports and make the calls only you can make: product direction, architecture, money, and anything risky.
Everything else happens without you, including pushing to GitHub, opening and merging pull requests, releasing, and fixing
production problems at night.</p>
<p>The chief of staff can do everything you can do in the app. It creates projects, repositories and teams, assigns models
to roles, starts and pauses work, and runs research. It never changes the rules that judge the work. Those are yours.</p>
<p>You reach the company from anywhere. The engine runs on your machine or a server, and you open it in a desktop app
(Tauri), a phone app, or a browser. All three show the same screens.</p>
<p>What stays strict is quality. The Quality department is independent. Nothing ships unless forge's checks pass, the
change is verified with evidence, and it is reviewed. Corrections become rules, and debt only goes down. More autonomy
never loosens that. You decide per project how much ships without asking you.</p>
</div>
</section>"""

whyno = """
<section id="whyno">
<span class="label sp">2. Why I said no, and what changes now</span>
<div class="lead"><p>Most of my "no" answers came from rules in forge's CLAUDE.md that you wrote earlier: forge never writes to
GitHub, agents never push, the desktop app comes later. You are changing those rules now, so the plan changes with them.
Here is how I would keep each one safe.</p></div>
<table class="table panel">
<tr><th>Earlier answer</th><th>New answer</th><th>How it stays safe</th></tr>
<tr><td>Forge never writes to GitHub</td><td class="ok">The Release department pushes branches, opens and merges PRs, and watches CI</td><td style="white-space:normal">Agents still never push. Forge's own release code pushes, only after the gate passes. Each project has a ship policy you set.</td></tr>
<tr><td>Orchestrator cannot create teams</td><td class="ok">The chief of staff creates projects, repositories and teams</td><td style="white-space:normal">It cannot loosen the method, raise budgets or answer your decisions. Those come to you as one-click proposals.</td></tr>
<tr><td>Desktop app later, no phone app</td><td class="ok">A Tauri desktop app, a phone app and the web, reachable from anywhere</td><td style="white-space:normal">Devices are paired once and reach the engine over an encrypted relay or tunnel. Your password, plus your device approving each new device.</td></tr>
<tr><td>No event-log database</td><td class="ok">Yes, when forge runs at company scale</td><td style="white-space:normal">Many clients, 24/7 work and crash recovery need it. It comes after the core works, not first.</td></tr>
<tr><td>No linked machines</td><td class="ok">Yes: teams can run on other computers or servers</td><td style="white-space:normal">Same fence and the same gate on every machine.</td></tr>
<tr><td>Themes</td><td class="sp">Still my suggestion: no</td><td style="white-space:normal">Pyre is forge's look and your own rule. Say so if you want themes anyway.</td></tr>
<tr><td>The sponsypal rule</td><td class="sp">Unchanged until you say so</td><td style="white-space:normal">The rule "never push to the real sponsypal" stays a hard rule until you lift it for that repository.</td></tr>
</table>
</section>"""

org = """
<section id="org">
<span class="label sp">3. The company</span>
<h2 class="disp t32">Who does what</h2>
<div class="col" style="gap:0;max-width:1100px">
 <div class="box sp" style="max-width:420px;margin:0 auto;text-align:center"><h3>You, the owner</h3><span class="t11 mut">Decisions, reports, policies, money. On any device.</span></div>
 <div class="vline"></div>
 <div class="box hi" style="max-width:520px;margin:0 auto;text-align:center"><h3>Chief of staff (the orchestrator)</h3><span class="t11 mut">Talks to you. Plans the company, creates projects and teams, routes work, writes the daily briefing. Uses tools, delegates research.</span></div>
 <div class="vline"></div>
 <div class="grid3">
  <div class="box"><h3>Product and research</h3><span class="t11 mut">Ideas, research, specs reviewed by fresh agents (Temper), the roadmap. Watches issues, analytics and feedback.</span></div>
  <div class="box"><h3>Engineering</h3><span class="t11 mut">One team per project: a lead, workers in their own sandbox, each task in its own copy. Builds the plan.</span></div>
  <div class="box ok"><h3>Quality (independent)</h3><span class="t11 mut">Checks, the ratchet, verification with video, Sparks review and a Judge. Turns every correction and escaped bug into a rule.</span></div>
  <div class="box"><h3>Release and operations</h3><span class="t11 mut">Branches, PRs, CI, the merge queue, releases and deploys. Watches production and rolls back.</span></div>
  <div class="box"><h3>Maintenance</h3><span class="t11 mut">Lint debt, dependency upgrades, security fixes, flaky tests. Low priority, never stops.</span></div>
  <div class="box"><h3>Support and intake</h3><span class="t11 mut">GitHub issues, error reports, user feedback. Sorts them and sends each to the right department.</span></div>
 </div>
 <div class="vline"></div>
 <div class="box" style="max-width:900px;margin:0 auto"><h3>Forge's method, under everyone</h3><span class="t11 mut">The fence around every agent, the gate before every merge and ship, budgets and the weekly Claude share, the audit log of every action. Agents cannot change it. You can loosen it per project.</span></div>
</div>
</section>"""

arch = """
<section id="arch">
<span class="label sp">4. How it runs</span>
<h2 class="disp t32">One engine, many screens</h2>
<div class="grid3" style="align-items:start">
 <div class="col" style="gap:12px">
  <span class="label">Where you are</span>
  <div class="box"><h3>Desktop app</h3><span class="t11 mut">Tauri window on your computer: tray icon, notifications, a live browser panel</span></div>
  <div class="box"><h3>Phone app</h3><span class="t11 mut">Briefing, Needs you, chat, push notifications, approve with one tap</span></div>
  <div class="box"><h3>Browser</h3><span class="t11 mut">The same screens from any computer</span></div>
 </div>
 <div class="col" style="gap:12px">
  <span class="label">Secure connection</span>
  <div class="box hi"><h3>Relay or tunnel</h3><span class="t11 mut">Paired devices only. Encrypted. Works from outside your home network. Live updates both ways.</span></div>
  <div class="box"><h3>Forge engine (Rust)</h3><span class="t11 mut">Always on, as a service on your PC or a server. Holds the company: departments, projects, teams, the event log, budgets, the tool server.</span></div>
 </div>
 <div class="col" style="gap:12px">
  <span class="label">Where work happens</span>
  <div class="box"><h3>Agents in fences</h3><span class="t11 mut">Claude Code, OpenCode, Codex and more. Each in its own box, with its own copy of the code, and later its own screen.</span></div>
  <div class="box"><h3>Other machines</h3><span class="t11 mut">Linked servers run more teams, with the same fence and gate</span></div>
  <div class="box ok"><h3>GitHub and production</h3><span class="t11 mut">Forge's release code pushes, opens PRs and deploys, only after the gate</span></div>
 </div>
</div>
</section>"""

# ---------------------------------------------------------------- desktop mockups

hq = frame("hq", """
<div class="col gap24">
 <div class="row between wrap gap16"><h1 class="disp t32">Headquarters</h1><div class="row"><span class="tag live">5 agents working</span><span class="tag">3 projects</span><span class="tag ok">0 broken builds</span></div></div>
 <div class="act emb" style="max-width:none">
  <div class="row between"><span class="label sp">Daily briefing from your chief of staff</span><span class="t11 mut">07:00</span></div>
  <span class="t16">Overnight: 6 changes shipped, 1 production error fixed, debt down 4. Two decisions wait for you.</span>
  <div class="grid3">
   <div class="col"><span class="label">Shipped</span><span>Systms: calendar sync v1, offline drafts</span><span>sponsypal: invoice PDF fix</span></div>
   <div class="col"><span class="label">In progress</span><span>Systms: Google sign-in (3 of 5 tasks)</span><span>Research: payments provider</span></div>
   <div class="col"><span class="label">Needs you</span><span class="sp">Pick the payments provider</span><span class="sp">Approve the database migration on sponsypal</span></div>
  </div>
  <div class="row"><button class="btn lit">Open decisions</button><button class="btn ghost">Read the full briefing</button></div>
 </div>
 <div class="grid3">
  <div class="dept"><div class="row between"><div class="row">""" + gl("researching") + """<span class="b">Product and research</span></div><span class="tag">2 agents</span></div><span class="t11 mut">Comparing 3 payment providers for Systms</span><div class="prog"><i class="on"></i><i class="on"></i><i class="now"></i><i></i></div></div>
  <div class="dept"><div class="row between"><div class="row">""" + gl("building") + """<span class="b">Engineering</span></div><span class="tag">3 teams</span></div><span class="t11 mut">11 tasks open, 2 building now</span><div class="prog"><i class="on"></i><i class="on"></i><i class="on"></i><i class="now"></i></div></div>
  <div class="dept"><div class="row between"><div class="row">""" + gl("verifying") + """<span class="b">Quality</span></div><span class="tag ok">pass rate 94%</span></div><span class="t11 mut">Verifying T14 with video. 2 new rules this week.</span><div class="meter"><i style="width:94%"></i></div></div>
  <div class="dept"><div class="row between"><div class="row">""" + gl("building") + """<span class="b">Release and operations</span></div><span class="tag">1 PR in CI</span></div><span class="t11 mut">Systms v0.9.2 deploying to staging</span><div class="prog"><i class="on"></i><i class="now"></i><i></i><i></i></div></div>
  <div class="dept"><div class="row between"><div class="row">""" + gl("idle") + """<span class="b">Maintenance</span></div><span class="tag">waiting</span></div><span class="t11 mut">Next: 3 dependency upgrades at 02:00</span></div>
  <div class="dept"><div class="row between"><div class="row">""" + gl("idle") + """<span class="b">Support and intake</span></div><span class="tag">0 new</span></div><span class="t11 mut">Last issue sorted 2 h ago</span></div>
 </div>
 <div class="group"><h2 class="label">Shipping log</h2><div class="feed" style="padding:0 16px">
  <div class="it"><span class="t11 mut">06:41</span>""" + gl("done") + """<span>Systms: offline drafts merged, PR #48, video evidence</span><span class="tag ok">shipped</span></div>
  <div class="it"><span class="t11 mut">03:12</span>""" + gl("done") + """<span>sponsypal: crash on empty invoice fixed after an error alert, rule added</span><span class="tag ok">shipped</span></div>
  <div class="it"><span class="t11 mut">02:05</span>""" + gl("done") + """<span>Maintenance: 41 lint debt items paid down</span><span class="tag">merged</span></div>
 </div></div>
</div>""")

chief = frame("chief", """
<div class="col gap16" style="max-width:860px">
 <h1 class="disp t32">Chief of staff</h1>
 <div class="col gap4"><span class="label">You</span><span class="t16">Start a web dashboard for Systms. Same login, Next.js, ship to staging when it works.</span></div>
 <div class="col gap12">
  <span class="label">Chief of staff</span>
  <span>Done. New project and team are set up. Research on the stack is running, and I'll start building when the plan is reviewed.</span>
  <div class="col gap4">
   <div class="row panel" style="padding:8px 12px">""" + gl("done") + """<span class="grow">Created repository systms-web from the Next.js preset</span><span class="tag ok">done</span></div>
   <div class="row panel" style="padding:8px 12px">""" + gl("done") + """<span class="grow">Hired a team: lead Opus, 2 workers Sonnet, verifier Haiku</span><span class="tag ok">done</span></div>
   <div class="row panel" style="padding:8px 12px">""" + gl("researching") + """<span class="grow">Research: share the login with the Systms backend</span><span class="tag live">running</span></div>
   <div class="row panel" style="padding:8px 12px">""" + gl("waiting") + """<span class="grow">Plan review by fresh reviewers, then the build starts</span><span class="tag">queued</span></div>
  </div>
  <div class="act spk" style="max-width:none">
   <span class="label sp">Needs your OK</span>
   <span>Ship policy for systms-web: ship to staging without asking; production only with your approval.</span>
   <div class="row"><button class="btn lit">Approve policy</button><button class="btn ghost">Change it</button></div>
  </div>
 </div>
 <div class="composer hot" style="margin-top:12px"><span class="text"><span class="hint">Tell the company what you want</span><span class="caret"></span></span><div class="tools"><span class="modelbtn"><span class="rt">Claude</span>Opus 5.5<span class="car">▾</span></span></div></div>
</div>""")

release = frame("release", """
<div class="col gap16">
 <div class="row between wrap"><h1 class="disp t32">Release and operations</h1><div class="seg"><a class="on">All projects</a><a>Systms</a><a>sponsypal</a></div></div>
 <div class="pipe">
  <div class="col gap4"><div class="colh"><span class="label">Built</span><span class="t11">2</span></div><div class="card">T21 Google sign-in<span class="t11 mut">Systms</span></div><div class="card">T9 PDF export<span class="t11 mut">sponsypal</span></div></div>
  <div class="col gap4"><div class="colh"><span class="label">Verified</span><span class="t11">1</span></div><div class="card live">T14 settings page<span class="t11 mut">video ready</span></div></div>
  <div class="col gap4"><div class="colh"><span class="label">Reviewed</span><span class="t11">1</span></div><div class="card">T12 calendar sync<span class="t11 mut">3 Sparks, Judge OK</span></div></div>
  <div class="col gap4"><div class="colh"><span class="label">PR open</span><span class="t11">1</span></div><div class="card live">PR #51 calendar sync<span class="t11 mut">CI running</span></div></div>
  <div class="col gap4"><div class="colh"><span class="label">Merged</span><span class="t11">4</span></div><div class="card">PR #48 offline drafts</div><div class="card">PR #47 empty invoice</div></div>
  <div class="col gap4"><div class="colh"><span class="label">Staging</span><span class="t11">1</span></div><div class="card live">v0.9.2<span class="t11 mut">deploying</span></div></div>
  <div class="col gap4"><div class="colh"><span class="label">Production</span><span class="t11">0</span></div><div class="card">v0.9.1<span class="t11 mut">live, healthy</span></div><div class="act spk" style="padding:8px"><span class="t11">v0.9.2 waits for you</span><button class="btn lit" style="height:28px">Ship v0.9.2</button></div></div>
 </div>
 <div class="grid2">
  <div class="group"><h2 class="label">Ship policy</h2><div class="col" style="padding:12px 16px;gap:8px">
   <div class="row between"><span>Systms, staging</span><span class="tag ok">ships by itself</span></div>
   <div class="row between"><span>Systms, production</span><span class="tag sp">asks you</span></div>
   <div class="row between"><span>Risky paths (auth, payments, migrations)</span><span class="tag sp">always ask you</span></div>
   <div class="row between"><span>sponsypal (real repo)</span><span class="tag bad">never pushes</span></div>
  </div></div>
  <div class="group"><h2 class="label">Production watch</h2><div class="col" style="padding:12px 16px;gap:8px">
   <div class="row between"><span>Errors, last hour</span><span class="ok">0</span></div>
   <div class="row between"><span>Last rollback</span><span class="mut">none in 14 days</span></div>
   <div class="row between"><span>Revert rate, 30 days</span><span>0.4%</span></div>
  </div></div>
 </div>
</div>""")

company = frame("company", """
<div class="col gap16" style="max-width:1000px">
 <h1 class="disp t32">Company settings</h1>
 <div class="group"><h2 class="label">Departments</h2>
  <div class="srow"><div class="col"><span class="b">Product and research</span><span class="t11 mut">Research cap per question</span></div><div class="row"><span class="modelbtn"><span class="rt">Claude</span>Sonnet 5.5<span class="car">▾</span></span><span class="input val" style="width:90px">$2</span></div><span class="switch on"></span></div>
  <div class="srow"><div class="col"><span class="b">Engineering</span><span class="t11 mut">Agents at once across all teams</span></div><div class="row"><span class="input val" style="width:90px">4</span></div><span class="switch on"></span></div>
  <div class="srow"><div class="col"><span class="b">Quality</span><span class="t11 mut">Independent. Cannot be switched off by agents.</span></div><div class="row"><span class="modelbtn"><span class="rt">Claude</span>Haiku 5.5<span class="car">▾</span></span></div><span class="switch on"></span></div>
  <div class="srow"><div class="col"><span class="b">Release and operations</span><span class="t11 mut">Pushes and PRs on GitHub after the gate</span></div><div class="row"><span class="tag">GitHub connected</span></div><span class="switch on"></span></div>
  <div class="srow"><div class="col"><span class="b">Maintenance</span><span class="t11 mut">Runs at night</span></div><div class="row"><span class="input val" style="width:120px">02:00 to 06:00</span></div><span class="switch on"></span></div>
  <div class="srow"><div class="col"><span class="b">Support and intake</span><span class="t11 mut">Reads issues labelled forge, and error alerts</span></div><div class="row"><span class="tag">issues</span><span class="tag">error alerts</span></div><span class="switch"></span></div>
 </div>
 <div class="group"><h2 class="label">Money</h2>
  <div class="srow"><div class="col"><span class="b">Weekly Claude share</span><span class="t11 mut">Forge stops starting agents at this share</span></div><div class="level"><span></span><span></span><span></span><span class="pick"></span><span></span><span></span><span></span></div><span>50%</span></div>
  <div class="srow"><div class="col"><span class="b">Monthly cap for other providers</span></div><span class="input val" style="width:120px">$150</span><span></span></div>
 </div>
 <div class="group"><h2 class="label">Devices</h2>
  <div class="srow"><div class="col"><span class="b">This computer</span><span class="t11 mut">Desktop app</span></div><span class="tag ok">paired</span><span></span></div>
  <div class="srow"><div class="col"><span class="b">Phone</span><span class="t11 mut">Last seen 4 min ago</span></div><span class="tag ok">paired</span><button class="btn ghost">Remove</button></div>
  <div class="srow"><div class="col"><span class="b">Pair a new device</span><span class="t11 mut">Scan the code with the forge phone app</span></div><button class="btn">Show pairing code</button><span></span></div>
 </div>
</div>""")

live = frame("eng", """
<div class="col gap16">
 <div class="row between wrap"><h1 class="disp t32">Engineering</h1><div class="seg"><a class="on">Live</a><a>Teams</a><a>Board</a></div></div>
 <div class="grid2" style="grid-template-columns:minmax(0,1.4fr) minmax(0,1fr)">
  <div class="col gap8">
   <div class="row between"><div class="row">""" + gl("verifying") + """<span class="b">Verifier on T14, Systms</span></div><div class="row"><span class="tag live">agent driving</span><span class="tag">recording</span></div></div>
   <div class="screen">
    <div style="height:34px;background:#e7e2d8;border-bottom:1px solid #d3ccbf;display:flex;align-items:center;padding:0 12px;gap:8px">localhost:5173/settings</div>
    <div style="padding:20px;display:flex;flex-direction:column;gap:10px"><b style="font-size:16px">Settings</b><div style="border:1px solid #ccc;padding:8px;width:260px;background:#fff">Calendar: Google</div><div style="border:1px solid #ccc;padding:8px;width:260px;background:#fff">Notifications: on</div><div style="background:#222;color:#fff;padding:8px 14px;width:max-content">Save</div></div>
    <span class="cursor" style="left:70px;top:206px"></span>
   </div>
   <div class="row"><button class="btn lit">Take control</button><button class="btn ghost">Point at something</button><span class="t11 mut">The agent waits while you drive, then continues.</span></div>
  </div>
  <div class="group"><h2 class="label">Teams</h2><div class="col">
   <div class="lrow">""" + gl("building") + """<div class="col"><span>Systms</span><span class="t11 mut">lead Opus, 2 workers, verifier Haiku</span></div><span class="tag live">2 working</span></div>
   <div class="lrow">""" + gl("verifying") + """<div class="col"><span>sponsypal</span><span class="t11 mut">lead Sonnet, 1 worker</span></div><span class="tag">verifying</span></div>
   <div class="lrow">""" + gl("researching") + """<div class="col"><span>systms-web</span><span class="t11 mut">new today, plan in review</span></div><span class="tag">planning</span></div>
  </div></div>
 </div>
</div>""")

# ---------------------------------------------------------------- phone mockups

phones = """
<div class="phones">
 <div class="phone"><div class="top"><span class="disp t13">Needs you</span><span class="count">2</span></div><div class="body">
  <div class="act spk" style="max-width:none"><span class="label sp">Decision, Systms</span><span class="t16">Which payments provider?</span><span class="t11 mut">Research compared 3. Recommended: Stripe, lowest effort, fees 2.9%.</span>
   <div class="col gap4"><button class="btn lit" style="width:100%">Stripe (recommended)</button><button class="btn" style="width:100%">Paddle</button><button class="btn ghost" style="width:100%">Ask the chief of staff</button></div></div>
  <div class="act" style="max-width:none"><span class="label">Ship, sponsypal</span><span>Database migration adds 2 columns. Verified on a copy, video attached.</span><div class="row"><button class="btn">Approve</button><button class="btn ghost">See evidence</button></div></div>
 </div><div class="bar"><a>Briefing</a><a class="on">Needs you</a><a>Chat</a><a>Company</a></div></div>

 <div class="phone"><div class="top"><span class="disp t13">Briefing</span><span class="t11 mut">07:00</span></div><div class="body">
  <span class="t16">6 shipped overnight. 1 production error fixed. 2 decisions wait.</span>
  <div class="group"><div class="feed" style="padding:0 12px">
   <div class="it" style="grid-template-columns:40px 16px minmax(0,1fr)"><span class="t11 mut">06:41</span>""" + gl("done") + """<span>Systms offline drafts shipped</span></div>
   <div class="it" style="grid-template-columns:40px 16px minmax(0,1fr)"><span class="t11 mut">03:12</span>""" + gl("done") + """<span>sponsypal crash fixed, rule added</span></div>
   <div class="it" style="grid-template-columns:40px 16px minmax(0,1fr)"><span class="t11 mut">now</span>""" + gl("building") + """<span>Systms Google sign-in, 3 of 5</span></div>
  </div></div>
  <div class="row between"><span class="mut">Claude week</span><span>38% of 50%</span></div><div class="meter"><i style="width:76%"></i></div>
 </div><div class="bar"><a class="on">Briefing</a><a>Needs you</a><a>Chat</a><a>Company</a></div></div>

 <div class="phone"><div class="top"><span class="disp t13">Chief of staff</span>""" + gl("thinking") + """</div><div class="body">
  <div class="col gap4"><span class="label">You</span><span>Pause sponsypal until Monday, and tell me what is stuck on Systms.</span></div>
  <div class="col gap8"><span class="label">Chief of staff</span><span>Paused sponsypal. Systms has one stuck task: T19 fails on the calendar token. It needs the CALENDAR_TOKEN_KEY you haven't entered.</span>
   <div class="row panel" style="padding:8px 10px">""" + gl("done") + """<span class="grow">Team sponsypal paused</span></div>
   <div class="act spk" style="max-width:none;padding:10px"><span>Enter CALENDAR_TOKEN_KEY</span><button class="btn lit">Enter key</button></div></div>
  <div class="composer" style="margin-top:auto"><span class="text" style="min-height:44px;font-size:13px"><span class="hint">Message</span></span></div>
 </div><div class="bar"><a>Briefing</a><a>Needs you</a><a class="on">Chat</a><a>Company</a></div></div>
</div>"""

# ---------------------------------------------------------------- flows

flows = (
    """
<section id="flows">
<span class="label sp">7. Flows</span>
<h2 class="disp t32">How work moves</h2>
<div class="key"><span><i style="border-color:rgba(255,176,46,.6)"></i>you</span><span><i style="border-color:var(--ember)"></i>forge's gate (can't be skipped)</span><span><i></i>agents</span></div>
<span class="b t16">A. "Build me a web dashboard": a new project from one message</span>
"""
    + flow([
        ("you", "You", "One message", "on phone or desktop"),
        ("", "Chief of staff", "Creates repo and team", "picks preset and models per role"),
        ("", "Product", "Research and spec", "reviewed by fresh agents"),
        ("you", "You", "Approve the policy", "only if new or risky"),
        ("", "Engineering", "Builds task by task", "each in its own sandbox"),
        ("gate", "Quality", "Checks, video, review", "fails go back to the worker"),
        ("", "Release", "PR, CI, staging", "by the ship policy"),
        ("", "Chief of staff", "Briefing", "what shipped, with evidence"),
    ])
    + """
<span class="b t16">B. Production breaks at 3 am</span>
"""
    + flow([
        ("", "Support and intake", "Error alert arrives", "from your error tracker"),
        ("", "Engineering", "Lead adds a fix task", "acceptance: the error is gone"),
        ("", "Worker", "Fixes and writes a test", "the test fails before the fix"),
        ("gate", "Quality", "Checks, verify, review", "plus a rule so it can't return"),
        ("", "Release", "Hotfix PR, CI, deploy", "or a rollback if the fix fails"),
        ("you", "You", "Read it at 7 am", "in the briefing; nothing to do"),
    ])
    + """
<span class="b t16">C. A decision only you can make</span>
"""
    + flow([
        ("", "Any department", "Hits a real choice", "architecture, money, product"),
        ("", "Chief of staff", "Writes it up", "options, a recommendation, the cost"),
        ("you", "You", "One tap on the phone", "or ask the chief of staff"),
        ("", "The team", "Continues by itself", "your answer is written into the brief"),
    ])
    + """
<span class="b t16">D. Agents improving the product without being asked</span>
"""
    + flow([
        ("", "Product", "Watches usage and issues", "daily"),
        ("", "Chief of staff", "Adds ideas to the backlog", "with research"),
        ("you", "You", "Plan it, or let it ship", "per project: which kinds of work ship without you"),
        ("", "Maintenance", "Debt, upgrades, security", "at night, always allowed"),
        ("gate", "Quality", "Same gate for everything", "autonomy never loosens it"),
    ])
    + "</section>"
)

roadmap = """
<section id="road">
<span class="label sp">8. How we get there</span>
<div class="lead"><p>The approved plan (Phases 0 to 4) is the foundation: bug fixes, the fence, the orchestrator on tools, subagents,
Stop everything. On top of it, in this order, each with its own design and review:</p></div>
<div class="grid4">
 <div class="box"><h3>1. Foundation</h3><span class="t11 mut">Phases 0 to 4, already approved</span></div>
 <div class="box"><h3>2. Chief of staff, full powers</h3><span class="t11 mut">Create projects, repos and teams; daily briefing</span></div>
 <div class="box"><h3>3. Release department</h3><span class="t11 mut">GitHub push, PRs, CI, merge queue, ship policies, staging deploys</span></div>
 <div class="box"><h3>4. Departments</h3><span class="t11 mut">Product, Maintenance, Support and intake with event triggers</span></div>
 <div class="box"><h3>5. Anywhere access</h3><span class="t11 mut">Device pairing, a secure relay, the phone app</span></div>
 <div class="box"><h3>6. Desktop app</h3><span class="t11 mut">Tauri window, tray, notifications</span></div>
 <div class="box"><h3>7. Scale</h3><span class="t11 mut">Event-log database, linked machines</span></div>
 <div class="box"><h3>8. Agent computers</h3><span class="t11 mut">A screen per agent, the live browser with Take control</span></div>
</div>
</section>"""

body = f"""<div class="doc">
<div class="row between wrap gap16"><div class="brand" style="padding:0"><canvas class="mark" style="width:18px;height:18px"></canvas>Forge, the software company</div><span class="t11 mut">Vision mockups, not approved Pyre parts. 2026-11-27.</span></div>
<nav class="toc"><a href="#understand">Understanding</a><a href="#whyno">Why the no's change</a><a href="#org">The company</a><a href="#arch">How it runs</a><a href="#desk">Desktop</a><a href="#phone">Phone</a><a href="#flows">Flows</a><a href="#road">Roadmap</a></nav>
{understanding}
{whyno}
{org}
{arch}
<section id="desk"><span class="label sp">5. Desktop app (Tauri), same screens on the web</span>
<h2 class="disp t32">Headquarters</h2><span class="mut">Your morning view: the briefing, every department live, the shipping log.</span>{hq}
<h2 class="disp t32">Chief of staff</h2><span class="mut">One message creates a project and a team. Each tool call shows as a card. What only you decide comes as an OK card.</span>{chief}
<h2 class="disp t32">Release and operations</h2><span class="mut">Every change from build to production, ship policies per project, production health.</span>{release}
<h2 class="disp t32">Engineering, live</h2><span class="mut">Watch an agent work in its browser, take control for a step (a login, a CAPTCHA), point at a problem.</span>{live}
<h2 class="disp t32">Company settings</h2><span class="mut">Departments on or off, models, money, paired devices.</span>{company}
</section>
<section id="phone"><span class="label sp">6. Phone app</span><h2 class="disp t32">The company in your pocket</h2>
<span class="mut">Built for one-tap decisions, the morning briefing and short orders to the chief of staff.</span>{phones}</section>
{flows}
{roadmap}
</div>"""

html = f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Forge vision</title>
<link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;700&family=Silkscreen&display=swap" rel="stylesheet"><style>{CSS}{EXTRA}</style></head><body>{body}<script>{JS}</script></body></html>"""

open(os.path.join(HERE, "vision.html"), "w").write(html)
print("wrote vision.html", len(html))
