import os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
CSS, JS = open('_base.css').read(), open('_base.js').read()
CLIP = '<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="square" stroke-linejoin="miter"><path d="M21 11.5 12.4 20.1a5.5 5.5 0 0 1-7.8-7.8l8.9-8.9a3.7 3.7 0 0 1 5.2 5.2l-8.9 8.9a1.8 1.8 0 0 1-2.6-2.6l8.3-8.3"/></svg>'

def page(title, body, extra=''):
    return f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{title}</title>
<link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;700&family=Silkscreen&display=swap" rel="stylesheet"><style>{CSS}{extra}</style></head><body>{body}<script>{JS}</script></body></html>'''

def side(active=''):
    chats = [('c1', 'Offline capture idea', 'idle'), ('c2', 'Why is T26 stuck', 'thinking'), ('c3', 'Weekly report, Systms', 'idle')]
    ch = ''.join(f'<a href="#" class="{"on" if k == active else ""}">{f"<span class=gl data-s={g}></span>" if g == "thinking" else ""}<span class="grow trunc">{t}</span></a>' for k, t, g in chats)
    repos = [('systms', 'building', 'Systms'), ('spf', 'stuck', 'sponsypal-forge'), ('forge', 'done', 'forge')]
    rp = ''.join(f'<a href="#" class="{"on" if k == active else ""}"><span class="gl" data-s="{g}"></span><span class="grow trunc">{t}</span></a>' for k, g, t in repos)
    return f'''<aside class="side">
<div class="brand"><canvas class="mark" style="width:18px;height:18px"></canvas>Forge</div>
<button class="btn" style="width:100%">New chat</button>
<nav class="nav"><span class="label" style="padding:0 10px 6px">Chats</span>{ch}</nav>
<nav class="nav"><a href="#" class="{"on" if active == "inbox" else ""}"><span class="gl" data-s="waiting"></span><span class="grow">Needs you</span><span class="count">3</span></a></nav>
<nav class="nav"><span class="label" style="padding:0 10px 6px">Repositories</span>{rp}</nav>
<div class="col" style="margin-top:auto;gap:10px">
 <div class="col" style="gap:6px;padding:0 10px"><div class="row between"><span class="mut">Spent today</span><span>$73.80</span></div><div class="meter"><i style="width:31%"></i></div></div>
 <nav class="nav"><a href="#" class="{"on" if active == "appsettings" else ""}"><span class="grow">App settings</span></a></nav>
</div></aside>'''

def rhead(tab):
    tabs = [('team', 'Team', '<span class="count">3</span>'), ('runs', 'Runs', ''), ('quality', 'Quality', ''), ('auto', 'Automations', ''), ('settings', 'Settings', '')]
    t = ''.join(f'<a href="#" class="{"on" if k == tab else ""}">{n} {c}</a>' for k, n, c in tabs)
    return f'''<div class="rhead"><div class="col" style="padding-bottom:10px"><h1 class="disp t24">sponsypal-forge</h1><span class="t11 mut">forge-dogfood branch, ~/Projects/sponsypal-forge</span></div><nav class="tabs grow">{t}</nav></div>'''

def rhead_systms(tab):
    return rhead(tab).replace('sponsypal-forge</h1><span class="t11 mut">forge-dogfood branch, ~/Projects/sponsypal-forge', 'Systms</h1><span class="t11 mut">main branch, ~/Projects/Systms')

KEYS = '<div class="keys"><span class="row"><span class="gl" data-s="building"></span>2 agents working</span><span><span class="k">↑↓</span>move</span><span><span class="k">⏎</span>open</span><span><span class="k">⌘K</span>commands</span></div>'

def shell(active, inner, keys=True):
    return f'<div class="app">{side(active)}<main class="main">{inner}{KEYS if keys else ""}</main></div>'

def modelbtn(rt='Claude', name='Default model'):
    return f'<button class="modelbtn" aria-haspopup="listbox"><span class="rt">{rt}</span><span class="trunc">{name}</span><span class="car">▾</span></button>'

def composer(text=None, hot=False, files='', lit=False, drag=False, menu=False, scope=False, model=('Claude', 'Default model')):
    body = f'<div class="text">{text}<span class="caret"></span></div>' if text else '<div class="text"><span class="hint">Ask about any project, or drop an idea</span></div>'
    if drag:
        body = '<div class="text" style="display:grid;place-items:center;min-height:90px"><span class="sp">Drop to attach: images, PDF, text files</span></div>'
    send = '<button class="btn lit">Send</button>' if lit else '<button class="btn off">Send</button>'
    cls = 'composer' + (' hot' if hot else '') + (' drag' if drag else '')
    scope_chip = '<button class="modelbtn"><span class="trunc">All repositories</span><span class="car">▾</span></button>' if scope else ''
    m = MENU if menu else ''
    return f'''<div class="{cls}">{f'<div class="files">{files}</div>' if files else ''}{body}<div class="tools"><button class="iconbtn" aria-label="Attach files" title="Attach files">{CLIP}</button><span style="position:relative">{modelbtn(*model)}{m}</span>{scope_chip}<span class="grow"></span>{send}</div>{'<canvas class="edge"></canvas>' if hot else ''}</div>'''

MENU = '''<div class="menu" role="listbox" style="left:0;bottom:40px">
 <div class="mh"><div class="input" style="min-height:32px">⌕ Filter models</div></div>
 <div class="grp">Claude Code</div>
 <div class="opt"><span></span><span class="col"><span>Default model</span><span class="t11 mut">From App settings: sonnet 5.5</span></span><span></span></div>
 <div class="opt cur"><span class="chk">■</span><span>opus 5.5</span><span class="t11 mut">smartest</span></div>
 <div class="opt"><span></span><span>sonnet 5.5</span><span class="t11 mut"></span></div>
 <div class="opt"><span></span><span>haiku 5.5</span><span class="t11 mut">fastest</span></div>
 <div class="grp">OpenCode</div>
 <div class="opt"><span></span><span class="mut">big-pickle</span><span class="tag">needs a provider</span></div>
 <div class="mf">Switching keeps the chat. The next reply uses the new model.</div>
</div>'''

FILES = '''<span class="fchip"><span class="ic img"></span><span class="col" style="min-width:0"><span class="trunc">capture-sheet.png</span><span class="t11 mut">412 KB</span></span><button class="x" aria-label="Remove capture-sheet.png">×</button></span>
<span class="fchip"><span class="ic">PDF</span><span class="col" style="min-width:0"><span class="trunc">brief-v2.pdf</span><span class="t11 mut">1.2 MB</span></span><button class="x" aria-label="Remove brief-v2.pdf">×</button></span>
<span class="fchip up"><span class="ic"><span class="gl" data-s="reading"></span></span><span class="col" style="min-width:0"><span class="trunc">notes.md</span><span class="t11 fl">Uploading…</span></span><button class="x" aria-label="Cancel notes.md">×</button></span>'''

def demo(title, note, inner, h='auto'):
    return f'<section class="col gap12"><div class="col gap4"><h2 class="b">{title}</h2><p class="mut">{note}</p></div><div style="position:relative;min-height:{h}">{inner}</div></section>'

out = {}

# 00 components: composer states, model menu, file chips, setting row
out['00-composer.html'] = page('Composer', f'''<div style="max-width:760px;margin:0 auto;padding:28px 20px 80px" class="col gap24">
<div class="col gap4"><h1 class="disp t32">Message box</h1><p class="mut t16">Every state of the composer used in the home chat and in Talk to the lead.</p></div>
{demo('At rest', 'Placeholder, paperclip and model menu. Send is out until there is something to send.', composer())}
{demo('Typing with files attached', 'The box catches fire while focused. Files show as chips above the text; each has a remove button. A file still uploading shows a reading glyph and cannot be sent yet.', composer('Here is the capture sheet on a phone, the tab bar is hidden under it', hot=True, files=FILES, lit=True))}
{demo('Dragging files over it', 'The whole box becomes the drop target. Paste works too.', composer(drag=True))}
{demo('Model menu open', 'A square menu, not the browser dropdown. Grouped by runtime, the current model marked, a filter field, and a note that switching keeps the chat. Arrow keys move, Enter picks, Esc closes.', '<div style="height:330px"></div>' + composer(menu=True, model=('Claude', 'opus 5.5')))}
{demo('A file that cannot be attached', 'Said in the box, in plain words, with what to do.', '<div class="col gap12">' + composer(files='<span class="fchip" style="border-color:rgba(255,90,69,.6)"><span class="ic bad">ZIP</span><span class="col" style="min-width:0"><span class="trunc">build.zip</span><span class="t11 bad">Not attached: use images, PDF or text</span></span><button class="x" aria-label="Remove build.zip">×</button></span>') + '</div>')}
</div>''')

def home_body():
    return f'''<div class="page" style="display:flex;align-items:center"><div style="width:min(720px,100%);margin:0 auto;padding-bottom:60px" class="col gap24">
<h1 class="disp t48">What are we building?</h1>
{composer('Systms captures should work offline on the subway', hot=True, lit=True)}
<div class="row wrap gap24 mut"><a class="row" href="#"><span class="gl" data-s="waiting"></span><span class="sp">3 things need you</span></a><span class="row"><span class="gl" data-s="building"></span>2 agents working</span><span>$73.80 spent today</span></div>
</div></div>'''
out['01-home.html'] = page('Home', shell('', home_body(), keys=False))

IDEA = '''<div class="act spk"><div class="row gap12"><span class="gl lg" data-s="idea"></span><div class="col grow"><span class="t11 sp">Added to the Systms backlog</span><span class="t16 b">B14 Offline capture with sync later</span></div><span class="tag">Not planned</span></div>
<p class="mut">Touches the capture sheet and the inbox API. No code changes until you choose.</p>
<div class="row wrap"><button class="btn">Plan it</button><button class="btn">Research first</button><button class="btn ghost">Drop it</button></div></div>'''
RESEARCH = '''<div class="act"><div class="row gap12"><span class="gl lg" data-s="researching"></span><div class="col grow"><span class="t11 sp">Research for Systms</span><span class="t16 b">Offline sync for Expo and Django</span></div><span class="tag live">Working</span></div>
<div class="molten" role="progressbar" aria-valuenow="62"><div class="fill" style="width:62%"><canvas></canvas></div></div>
<ol style="list-style:none" class="col gap4"><li class="ok">Read the Expo SQLite and background sync docs</li><li class="fl">Comparing WatermelonDB with a small custom queue</li><li class="mut">Write a recommendation with an estimate</li></ol>
<div class="row"><span class="mut grow">$0.84 of $2.00</span><button class="btn ghost">Stop research</button></div></div>'''

def chat_body():
    return f'''<div class="page"><div style="width:min(720px,100%);margin:0 auto;height:100%" class="col gap16">
<div class="row between"><h1 class="b trunc">Offline capture idea</h1><span class="row t11 mut"><span class="gl" data-s="building"></span>2 agents working</span></div>
<div class="col gap24 grow" style="overflow:auto">
 <div style="align-self:flex-end;max-width:80%" class="col gap8"><div class="files" style="padding:0;justify-content:flex-end"><span class="fchip"><span class="ic img"></span><span class="col"><span class="trunc">subway-sketch.png</span><span class="t11 mut">220 KB</span></span></span></div><div style="background:var(--s2);border:1px solid var(--line2);padding:10px 14px">New idea for Systms: captures should work offline, like on the subway, and sync when I'm back online. Sketch attached.</div></div>
 <div class="col gap12"><span class="row t11 sp"><span class="gl" data-s="done"></span>Orchestrator</span><p>Good one. It touches the capture sheet, where T26 is still stuck, so I kept it out of the current plan and put it in the backlog.</p>{IDEA}</div>
 <div style="align-self:flex-end;background:var(--s2);border:1px solid var(--line2);padding:10px 14px">Research first.</div>
 <div class="col gap12"><span class="row t11 sp"><span class="gl" data-s="done"></span>Orchestrator</span><p>A research agent is on it. It reads, compares and writes a recommendation. It does not touch code and stops at $2.</p>{RESEARCH}</div>
</div>
{composer(scope=False, model=('Claude', 'sonnet 5.5'))}
</div></div>'''
out['02-chat.html'] = page('Chat', shell('c1', chat_body(), keys=False))

PIPE = '''<ol style="list-style:none;display:grid;grid-template-columns:repeat(5,minmax(140px,1fr));border:1px solid var(--line);overflow-x:auto">
<li class="col gap4" style="padding:12px 14px;border-right:1px solid var(--line)"><span class="row between"><b>Lead</b><span class="gl" data-s="thinking"></span></span><span class="t11 mut">Re-planning T57</span></li>
<li class="col gap4" style="padding:12px 14px;border-right:1px solid var(--line)"><span class="row between"><b>Workers 2/2</b><span class="gl" data-s="building"></span></span><span class="t11 mut trunc">T48 editing inbox.tsx</span><span class="t11 mut trunc">T55 reading google.ts</span></li>
<li class="col gap4" style="padding:12px 14px;border-right:1px solid var(--line);background:rgba(255,90,69,.06);box-shadow:inset 0 0 0 1px rgba(255,90,69,.55)"><span class="row between"><b>Verifier</b><span class="gl" data-s="stuck"></span></span><span class="t11 bad trunc">T54 on phone width</span><span class="t11 bad trunc">T26 and T27 rejected 3 times</span></li>
<li class="col gap4" style="padding:12px 14px;border-right:1px solid var(--line)"><span class="row between"><b>Gate</b><span class="gl" data-s="idle"></span></span><span class="t11 mut">Nothing waiting</span></li>
<li class="col gap4" style="padding:12px 14px"><span class="row between"><b>main</b><span class="gl" data-s="done"></span></span><span class="t11 ok">40 merged</span><span class="t11 mut">Last one 6 min ago</span></li></ol>'''

def card(tid, title, glyph='', tag='', tagc='', note='', notec='mut', sel=False, stuck=False):
    bc = 'var(--flame)' if sel else 'rgba(255,90,69,.5)' if stuck else 'var(--line)'
    bg = 'var(--s2)' if sel else 'var(--s1)'
    g = f'<span class="gl" data-s="{glyph}"></span>' if glyph else ''
    return f'<a href="#" class="col gap4" style="border:1px solid {bc};background:{bg};padding:10px 12px"><span class="row between t11 mut"><span class="row">{g}{tid}</span>{f"<span class=\"tag {tagc}\">{tag}</span>" if tag else ""}</span><span>{title}</span>{f"<span class=\"t11 {notec}\">{note}</span>" if note else ""}</a>'

def board(sel26=False):
    return f'''<section style="display:grid;grid-template-columns:repeat(4,minmax(170px,1fr)) 56px;gap:12px;overflow-x:auto">
<div class="col gap8"><h3 class="row between label" style="height:28px;border-bottom:1px solid var(--line)">To do<span>4</span></h3>{card('T55','Google sign-in button on sign-in and sign-up',tag='try 2 of 3')}{card('T56','Speech-to-text for voice captures')}{card('T57','Hold-to-talk voice capture',note='Starts after T56')}</div>
<div class="col gap8"><h3 class="row between label" style="height:28px;border-bottom:1px solid var(--line)">Building<span>1</span></h3>{card('T48','Complete and reschedule items from Inbox and Today','building',note='Editing app/(tabs)/inbox.tsx')}</div>
<div class="col gap8"><h3 class="row between label" style="height:28px;border-bottom:1px solid var(--line)">Checking<span>1</span></h3>{card('T54','Schedule shows the day plan and unplaced tasks','verifying','try 3 of 3',note='Verifier on desktop and phone',notec='fl')}</div>
<div class="col gap8"><h3 class="row between label" style="height:28px;border-bottom:1px solid var(--line)"><span class="bad">Stuck</span><span>2</span></h3>{card('T26','Capture sheet posts text and offers Undo','stuck','3 of 3 used','bad','Covers the tab bar on phones','bad',sel=sel26,stuck=True)}{card('T27','Inbox lists items in three sections','waiting','needs D14','sp','Waiting for your answer','sp',stuck=True)}</div>
<a href="#" class="col gap8" style="border:1px dashed var(--line2);align-items:center;padding:12px 0;color:var(--muted)"><span class="gl" data-s="done"></span><b class="ok">40</b><span class="t11" style="writing-mode:vertical-rl">Done</span></a>
</section>'''

DECISION = '''<div class="col gap16" style="padding:16px 18px"><nav class="seg"><a class="on">Lead</a><a>Keys <span class="count">3</span></a><a>Reports</a><a>Activity</a></nav>
<div class="act emb" style="max-width:none"><div class="row between"><span class="t11 sp">Decision D14, blocks T27</span><span class="t11 mut">4 min ago</span></div><p class="t16">T26 and T27 only fail on phone width. Re-check them on a device build, or accept the desktop evidence for now?</p><div class="row wrap"><button class="btn">Device build</button><button class="btn">Desktop for now</button></div><div class="row"><div class="input grow">Or write your own answer</div><button class="btn lit">Answer</button></div></div>
<div style="align-self:flex-end;background:var(--s2);border:1px solid var(--line2);padding:10px 14px;max-width:85%">Why are the two tasks stuck?</div>
<span class="t11 sp">Lead, just now</span><div style="border:1px solid var(--line);padding:10px 12px">Both pass on desktop. On a phone the capture sheet covers the tab bar, so the verifier rejects the screenshot. I asked you in D14 instead of loosening the check.</div>
</div>'''

def team_body(task=False):
    detail = TASKPANEL if task else DECISION
    composer_part = '' if task else f'<div style="margin-top:auto;padding:12px 18px;border-top:1px solid var(--line)">{composer(scope=False, model=("Claude","haiku 5.5")).replace("Ask about any project, or drop an idea","Ask the lead, or say what to change")}</div>'
    return f'''{rhead_systms('team')}<div style="flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,1fr) 400px">
<div class="col gap16" style="padding:16px 28px;min-height:0;overflow:auto">{PIPE}
<div class="row wrap gap24"><div class="col gap4" style="width:260px"><div class="row" style="align-items:baseline"><span class="t24 b">40</span><span class="mut">of 48 tasks done</span></div><div class="prog">{'<i class="on"></i>'*16}<i class="now"></i><i></i><i></i><i></i></div></div><span class="br">agents <b>2/2</b></span><span class="br">spent <b>$22.44</b></span><span class="br">stuck <b class="bad">2</b></span><span class="row" style="margin-left:auto"><button class="btn">Pause team</button><button class="btn ghost">Ask for a report</button></span></div>
{board(task)}</div>
<aside class="col" style="border-left:1px solid var(--line);min-height:0;overflow:auto">{detail}{composer_part}</aside></div>'''

TASKPANEL = '''<div class="col gap16" style="padding:16px 18px"><div class="row between"><span class="row t11 mut"><span class="gl" data-s="stuck"></span>T26</span><button class="btn ghost">Close</button></div>
<h2 class="t16 b">Capture sheet posts text and offers Undo</h2>
<div class="banner bad" style="flex-direction:column;align-items:flex-start;color:var(--ink)"><b class="bad">Stuck after 3 tries</b><span>On phone width the sheet covers the tab bar, so the verifier rejected it each time. Desktop passes.</span></div>
<span class="label">What happened</span>
<ol style="list-style:none;border-left:1px solid var(--line2);margin-left:4px" class="col">
<li style="padding:0 0 10px 16px;position:relative"><i style="position:absolute;left:-4px;top:6px;width:7px;height:7px;background:var(--flame)"></i>Worker built it <span class="mut">41 min ago</span></li>
<li style="padding:0 0 10px 16px;position:relative"><i style="position:absolute;left:-4px;top:6px;width:7px;height:7px;background:var(--bad)"></i>Verifier rejected: sheet overlaps the tab bar on phones</li>
<li style="padding:0 0 10px 16px;position:relative"><i style="position:absolute;left:-4px;top:6px;width:7px;height:7px;background:var(--flame)"></i>Worker raised the sheet above the tab bar</li>
<li style="padding:0 0 10px 16px;position:relative"><i style="position:absolute;left:-4px;top:6px;width:7px;height:7px;background:var(--bad)"></i>Verifier rejected <span class="mut">5 min ago</span></li></ol>
<span class="label">Done when</span><span class="mut">The sheet posts text, shows Undo for 5 s, and never covers the tab bar at phone width. Depends on T22.</span>
<div class="col" style="border-top:1px solid var(--line)"><div class="row between" style="padding:10px 0;border-bottom:1px solid var(--line)"><span>▸ Worker log, try 3</span><span class="mut t11">41 tool calls</span></div><div class="row between" style="padding:10px 0;border-bottom:1px solid var(--line)"><span>▸ Verifier log, try 3</span><span class="bad t11">FAIL</span></div></div>
<span class="label">Note for the worker</span><div class="input val">Keep the sheet inside the safe area above the tab bar</div>
<div class="row"><button class="btn lit grow">Try again with note</button><button class="btn ghost">Cancel task</button></div>
<span class="t11 mut">Try again gives it 3 new tries in the same worktree. Cancel drops it, and the lead plans around it.</span></div>'''

out['03-team.html'] = page('Team', shell('systms', team_body()))
out['04-team-task.html'] = page('Team task', shell('systms', team_body(True)))

def runs_body():
    rows = [('pass','ok','check','No new lint violations','forge/831694-show-number-open-pairs','15 h',False),('pass','ok','verify','110 passed','forge/831694-show-number-open-pairs','15 h',False),('fail','bad','verify','176 passed, 2 failed: creators-id-link-proposal','forge-dogfood','17 h',True),('pass','ok','agent','Show the number of open pairs, merged','forge/831694-show-number-open-pairs','15 h',False),('fail','bad','check','1 type error','forge/931967-account-linking','17 h',False),('pass','ok','check','No new lint violations','forge-dogfood','17 h',False)]
    tr = ''.join(f'<tr class="{"sel" if s else ""}"><td><span class="tag {c}">{r}</span></td><td>{k}</td><td class="trunc" style="max-width:340px">{m}</td><td class="mut trunc" style="max-width:220px">{b}</td><td class="mut">{w} ago</td></tr>' for r,c,k,m,b,w,s in rows)
    return f'''{rhead('runs')}<div style="flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,1fr) 420px">
<div class="col gap16" style="padding:16px 28px;overflow:auto">
<div class="row wrap gap24"><span class="br">checks pass <b class="bad">61%</b></span><span class="br">verify <b class="bad">79%</b></span><span class="br">reverts 30 days <b class="ok">0%</b></span><span class="br">lint debt <b>6381</b></span><span class="br">spent today <b>$51.36</b></span></div>
<div class="row wrap"><button class="btn lit">Verify my changes</button><button class="btn">Run checks</button><button class="btn ghost">Verify everything</button><button class="btn ghost">Find new pages</button><span class="grow"></span><nav class="seg"><a class="on">All runs</a><a>Checks</a><a>Verify</a><a>Agent tasks <span class="count">2</span></a></nav><button class="modelbtn"><span class="trunc">All branches</span><span class="car">▾</span></button></div>
<div class="panel"><table class="table"><thead><tr><th>Result</th><th>Kind</th><th>Summary</th><th>Branch</th><th>When</th></tr></thead><tbody>{tr}</tbody></table></div>
<span class="mut t11">Showing the latest 50 runs. <button class="btn ghost" style="margin-left:8px">Load older</button></span>
</div>
<aside class="col gap16" style="border-left:1px solid var(--line);padding:16px 18px;overflow:auto">
<div class="row between"><span class="tag bad">fail</span><button class="btn ghost">Close</button></div>
<h2 class="t16 b">Verify on forge-dogfood, 17 h ago</h2><span class="mut">176 passed, 2 failed. Commit eb07bcb.</span>
<span class="label">Failed</span>
<div class="col gap8"><div class="panel col" style="border-color:rgba(255,90,69,.55)"><div class="thumb" style="height:120px;border:0;border-bottom:1px solid var(--line)"><span class="mut">screenshot</span></div><div class="col gap4" style="padding:10px 12px"><span class="row between"><b>creators-id-link-proposal</b><span class="tag">desktop</span></span><span class="t11 bad">Expected text "Link proposed" not found</span><a class="fl t11" href="#">Watch video</a></div></div>
<div class="panel col" style="border-color:rgba(255,90,69,.55)"><div class="thumb" style="height:120px;border:0;border-bottom:1px solid var(--line)"><span class="mut">screenshot</span></div><div class="col gap4" style="padding:10px 12px"><span class="row between"><b>creators-id-link-proposal</b><span class="tag">phone</span></span><span class="t11 bad">Sideways overflow: 412px wide page</span></div></div></div>
<details class="panel"><summary class="row" style="height:38px;padding:0 12px;color:var(--muted);cursor:pointer">▸ 176 passed</summary></details>
</aside></div>'''
out['05-runs.html'] = page('Runs', shell('spf', runs_body()))

def quality_body(view):
    rules = '''<div class="col gap16"><div class="row wrap gap24" style="align-items:flex-end"><div class="col gap4" style="min-width:260px"><span class="label">Lint debt</span><div class="row" style="align-items:baseline"><span class="t32 b">6381</span><span class="mut">left of 6389</span></div></div><div class="col gap4 grow" style="max-width:420px"><span class="row between t11 mut"><span>Paid down</span><span>0.1%</span></span><div class="molten"><div class="fill" style="width:2%"><canvas></canvas></div></div></div></div>
<p class="mut" style="max-width:68ch">Debt only goes down. Fixing a violation lowers it for good, and new code can never add to it.</p>
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px">
<div class="panel"><table class="table"><thead><tr><th>Rule</th><th style="text-align:right">Left</th></tr></thead><tbody><tr><td>forge(no-comments)</td><td style="text-align:right">6165</td></tr><tr><td>forge(no-use-effect)</td><td style="text-align:right">107</td></tr><tr><td>forge(no-raw-timers)</td><td style="text-align:right">42</td></tr><tr><td>eslint(no-unused-expressions)</td><td style="text-align:right">31</td></tr></tbody></table></div>
<div class="panel"><table class="table"><thead><tr><th>File with most debt</th><th style="text-align:right">Left</th></tr></thead><tbody><tr><td class="trunc">src/pipeline/ingest.ts</td><td style="text-align:right">146</td></tr><tr><td>src/db/migrate.ts</td><td style="text-align:right">116</td></tr><tr><td>src/lib/queries.ts</td><td style="text-align:right">104</td></tr><tr><td>src/lib/public/data.ts</td><td style="text-align:right">100</td></tr></tbody></table></div></div>
<div class="group"><h2 class="label">Checks</h2><div class="lrow"><span class="gl" data-s="done"></span><div class="col"><b>types</b><span class="t11 mut">npm run typecheck</span></div><span class="tag ok">passed</span></div><div class="lrow"><span class="gl" data-s="done"></span><div class="col"><b>lint</b><span class="t11 mut">npx oxlint --format json src, ratcheted</span></div><span class="tag ok">passed</span></div></div>
<div class="group"><h2 class="label">Make a rule from a correction</h2><div class="col gap12" style="padding:14px 16px"><p class="mut">Say what you had to correct. An agent turns it into a check in this repository's own tools, records existing cases as debt, and proves it fires.</p><div class="composer"><div class="text"><span class="hint">Agents keep fetching data inside client components</span></div><div class="tools"><button class="iconbtn" aria-label="Attach">''' + CLIP + '''</button><span class="grow"></span><button class="btn off">Make rule</button></div></div>
<div class="lrow" style="padding:12px 0 0;border:0"><span class="gl" data-s="idea"></span><div class="col"><b>Suggested from your Claude Code history</b><span class="t11 mut">No new ideas: the corrections found are covered already.</span></div><button class="btn">Read my history again</button></div></div></div></div>'''
    feats = '''<div class="col gap16"><div class="row wrap gap12"><div class="input" style="width:280px">⌕ Filter by id or path</div><span class="mut">89 of 118 can be verified, 15 have steps</span><span class="grow"></span><button class="btn ghost">Find new pages</button><button class="btn lit">Verify 3 selected</button></div>
<div class="panel"><table class="table"><thead><tr><th style="width:36px"></th><th>Feature</th><th>Path</th><th>Signed in</th><th>Steps</th><th>State</th></tr></thead><tbody>''' + ''.join(f'<tr class="{"sel" if s else ""}"><td><span style="display:inline-block;width:14px;height:14px;border:1px solid var(--line2);{"background:var(--ember)" if c else ""}"></span></td><td class="b">{i}</td><td class="mut">{p}</td><td>{a}</td><td>{st}</td><td><span class="tag {tc}">{t}</span></td></tr>' for i,p,a,st,t,tc,c,s in [('brands','/brands','yes','14','active','ok',True,False),('brands-slug','/brands/nordvpn','yes','3','active','ok',True,True),('creators','/creators','yes','14','active','ok',True,False),('admin-users-id','—','yes','—','skipped','',False,False),('blog','/blog','no','—','active','ok',False,False)]) + '''</tbody></table></div></div>'''
    seg = f'<nav class="seg"><a class="{"on" if view=="rules" else ""}">Rules and debt</a><a class="{"on" if view=="features" else ""}">Features <span class="t11 mut">118</span></a></nav>'
    return f'''{rhead('quality')}<div class="page col gap16">{seg}{rules if view=="rules" else feats}</div>'''
out['06-quality-rules.html'] = page('Quality: rules', shell('spf', quality_body('rules')))
out['07-quality-features.html'] = page('Quality: features', shell('spf', quality_body('features')))

def auto_body():
    rows = [('Morning verify','Verify every page','Daily at 07:00','Tomorrow 07:00','Passed, 3 h ago',True,'done'),('Nightly gardening','Agent task','Daily at 02:00','Tonight 02:00','Merged 8 fixes, 22 h ago',True,'done'),('GitHub issues','GitHub issues, label forge','Every 3 h','In 1 h','No new issues',False,'idle')]
    lr = ''.join(f'<div class="lrow"><span class="gl" data-s="{g}"></span><div class="col gap4"><span class="row"><b>{n}</b><span class="tag">{k}</span>{"" if on else "<span class=tag>paused</span>"}</span><span class="t11 mut">{w}. Next: {nx}. Last: {l}.</span></div><div class="row"><span class="switch {"on" if on else ""}" role="switch" aria-checked="{str(on).lower()}"></span><button class="btn">Run now</button><button class="btn ghost">Edit</button></div></div>' for n,k,w,nx,l,on,g in rows)
    tpl = ''.join(f'<div class="lrow"><span></span><div class="col"><b>{t}</b><span class="t11 mut">{d}</span></div><button class="btn ghost">Set up</button></div>' for t,d in [('Spot repeated mistakes','Weekly, an agent reviews recent commits for repeated anti-patterns and proposes rules. Nothing is changed.'),('Find new pages','Daily, add pages that appeared in the app to the feature map.'),('Blank automation','Pick what it does and when.')])
    return f'''{rhead('auto')}<div class="page col gap24"><div class="group"><h2 class="label">Running on their own</h2>{lr}</div><div class="group"><h2 class="label">Add one</h2>{tpl}</div></div>'''
out['08-automations.html'] = page('Automations', shell('spf', auto_body()))

def srow(name, help_, control, value=''):
    return f'<div class="srow"><div class="col"><b>{name}</b><span class="t11 mut">{help_}</span></div><div>{control}</div><div class="row end" style="min-width:120px">{value}</div></div>'

def level(n, pick, rec, lo, hi):
    marks = ''.join(f'<span class="{"pick" if i==pick else "rec" if i==rec else ""}"></span>' for i in range(n))
    return f'<div class="col gap4"><div class="level" role="slider">{marks}</div><div class="ends t11 mut"><span>{lo}</span><span>{hi}</span></div></div>'

def reposettings_body():
    return f'''{rhead('settings')}<div class="page col gap24" style="max-width:1100px">
<div class="group"><h2 class="row between"><span class="label">The method</span><span class="tag ok">strict</span></h2>
{srow('Gate','Agents cannot finish until checks and verification pass.','<span class="switch on" role="switch"></span>')}
{srow('Ratchet','New problems fail; recorded debt may only go down.','<span class="switch on" role="switch"></span>')}
{srow('Verification','Every touched feature must pass its verifier.','<span class="switch on" role="switch"></span>')}
{srow('Evidence','Verifiers must leave something you can review.','<span class="switch on" role="switch"></span>')}
{srow('Protection','Agents cannot change rules, checks, the method or recorded debt.','<span class="switch on" role="switch"></span>')}
{srow('Protected paths','Agents may not touch these at all.','<div class="input val">src/billing/**</div>','<span class="t11 ok">Saved</span>')}</div>
<div class="group"><h2 class="row between"><span class="label">Team</span><span class="tag live">Working</span></h2>
{srow('Lead','Plans and asks you.',modelbtn('Claude','sonnet 5.5'))}
{srow('Workers','Build one task each.',modelbtn('Claude','haiku 5.5'))}
{srow('Verifier','Checks each task, read-only.',modelbtn('Claude','haiku 5.5'))}
{srow('Agents at once','On this machine.',level(8,1,1,'1','8'),'<span>2 agents</span>')}
{srow('Merge on its own','After the verifier and the gate pass.','<span class="switch on" role="switch"></span>')}
{srow('Brief','Changing it makes the lead plan again.','<span class="mut trunc">Systms product vision and development brief, 4,212 words</span>','<button class="btn">Edit brief</button>')}</div>
<div class="group"><h2 class="row between"><span class="label">Checks</span><button class="btn ghost">Add a check</button></h2>
{srow('types','Fails when the command exits with an error.','<div class="input val t11">npm run typecheck</div>','<button class="btn ghost">Remove</button>')}
{srow('lint','oxlint JSON, ratcheted: old findings are debt, new ones fail.','<div class="input val t11">npx oxlint --format json src</div>','<button class="btn ghost">Remove</button>')}</div>
<div class="group"><h2 class="row between"><span class="label">Verifiers</span><button class="btn ghost">Add a verifier</button></h2>
{srow('browser','Opens each feature page, follows its steps, records video and screenshots.','<div class="select">Browser</div>','<button class="btn ghost">Remove</button>')}</div>
<div class="group"><h2 class="label">Dev server and features</h2>
{srow('Dev server','The command and address agents verify against.','<div class="row"><div class="input val grow t11">npx next dev -p 3100</div><div class="input val t11" style="width:200px">http://localhost:3100</div></div>')}
{srow('Find features','How new pages get into the feature map.','<div class="select">Next.js app router pages</div>')}
{srow('Phone checks','Also verify at phone width; sideways overflow fails.','<span class="switch on" role="switch"></span>')}</div>
<div class="group"><h2 class="label">Agents in this repository</h2>
{srow('Instructions','Added to every task here; they win over AGENTS.md.','<div class="input val t11" style="min-height:64px;align-items:flex-start;padding-top:8px">Treat every task as skip egm. Never push…</div>','<button class="btn ghost">Edit</button>')}
{srow('Worktree setup','Runs in each new task worktree.','<div class="input val t11">.forge/worktree-db.sh setup</div>')}</div>
<div class="group"><h2 class="label">Presets</h2>{srow('ts-web-poteto','React and Next.js rules as a starting point. Copies its files once; then they are yours.','<span></span>','<button class="btn ghost">Copy in</button>')}{srow('python-ruff','Python with ruff, ratcheted.','<span></span>','<button class="btn ghost">Copy in</button>')}</div>
<div class="group"><h2 class="label">Maintenance</h2>{srow('Update forge setup','Brings the config, agent skill and feature map to this version. Keeps your checks, rules and debt.','<span></span>','<button class="btn">Update</button>')}{srow('Remove from forge','Only unregisters it here. Nothing in the repository is deleted.','<span></span>','<button class="btn ghost">Remove</button>')}</div>
<span class="t11 mut">Each row saves when you change it. A short "Saved" confirms it.</span></div>'''
out['09-repo-settings.html'] = page('Repo settings', shell('spf', reposettings_body()))
CONFIRM = '''<div style="position:fixed;inset:0;background:rgba(0,0,0,.7);display:grid;place-items:center;z-index:50"><div class="panel" style="width:min(520px,94vw);border-color:var(--line2)">
<div class="row between" style="height:44px;padding:0 16px;border-bottom:1px solid var(--line)"><b class="label" style="color:var(--ink)">Loosen the method?</b><button class="btn ghost" aria-label="Close">×</button></div>
<div class="col gap16" style="padding:16px"><p class="t16">Turn off the ratchet for sponsypal-forge?</p><p class="mut">New lint problems will be reported but will no longer fail. Agents can finish with more debt than before. Every agent task will show that the ratchet is off.</p>
<div class="row end"><button class="btn ghost">Keep it on</button><button class="btn">Turn off the ratchet</button></div></div></div></div>'''
out['13-confirm-loosen.html'] = page('Loosen the method', shell('spf', reposettings_body().replace('<div class="page col gap24" style="max-width:1100px">', CONFIRM + '<div class="page col gap24" style="max-width:1100px">')))

def appsettings_body():
    return f'''<div class="page col gap24" style="max-width:1100px"><div class="col gap4"><h1 class="disp t32">App settings</h1><span class="mut t16">For every repository.</span></div>
<div class="group"><h2 class="label">Models</h2>
{srow('Default model','Used when a chat, task or team role does not pick one.',modelbtn('Claude','sonnet 5.5'),'<span class="t11 mut">Claude Code</span>')}
{srow('Permissions','What headless agents may run without asking.','<div class="select">Edit files, run forge, npm, node and git</div>')}
{srow('Where agents work','Own worktree per task lets several run at once.','<div class="select">Own worktree and branch per task</div>')}</div>
<div class="group"><h2 class="label">Agents</h2>
{srow('Commit finished work','Agents commit on their branch when they finish.','<span class="switch on" role="switch"></span>')}
{srow('Notify me','A desktop notification when something needs you.','<span class="switch on" role="switch"></span>')}</div>
<div class="group"><h2 class="label">Budgets and limits</h2>
{srow('Per task','Claude Code stops the agent here.',level(6,2,2,'$2','$40'),'<span>$10</span>')}
{srow('Per repository per day','No new agents once a repository spent this today.',level(6,2,2,'$10','$200'),'<span>$80</span>')}
{srow('Stop a silent agent','No output between steps for this long.',level(6,2,2,'2 min','30 min'),'<span>7.5 min</span>')}
{srow('Silent inside a step','One tool call running this long without output.',level(6,3,3,'5 min','60 min'),'<span>20 min</span>')}
{srow('Most tool calls per task','Catches agents that loop.',level(6,3,3,'50','1000'),'<span>250</span>')}
{srow('Time limit per task','0 means no limit; agents are stopped for silence instead.','<div class="input" style="max-width:120px">0 min</div>')}</div>
<div class="group"><h2 class="row between"><span class="label">Remote access</span><span class="tag fire">on</span></h2>
{srow('Password','Any device that is not this machine signs in with it.','<div class="input" style="max-width:320px">New password, 12 characters or more</div>','<button class="btn">Change</button>')}
{srow('Address','Open this on your phone, on the same network.','<span class="val">http://192.168.1.171:4545</span>')}</div>
<div class="group"><h2 class="label">This machine</h2><div class="row wrap" style="padding:14px 16px"><span class="tag ok">claude found</span><span class="tag ok">node found</span><span class="tag ok">git found</span><span class="mut t11">Forge CLI 0.1.0</span></div></div></div>'''
out['10-app-settings.html'] = page('App settings', shell('appsettings', appsettings_body(), keys=False))

def inbox_body():
    return f'''<div class="page col gap24" style="max-width:960px"><div class="col gap4"><h1 class="disp t32">Needs you</h1><span class="mut t16">Only what is waiting on you, across every repository.</span></div>
<div class="panel"><div class="lrow"><span class="gl" data-s="waiting"></span><div class="col"><span class="t16">Systms asks: re-check T26 and T27 on a device build?</span><span class="mut">Blocks T27. The lead asked 4 minutes ago.</span></div><div class="row"><button class="btn ghost">Open</button><button class="btn lit">Answer</button></div></div>
<div class="lrow"><span class="gl" data-s="waiting"></span><div class="col"><span class="t16">Systms needs 3 keys</span><span class="mut trunc">GOOGLE_WEB_CLIENT_SECRET, CALENDAR_TOKEN_KEY, CALENDAR_PROVIDER</span></div><button class="btn">Enter keys</button></div>
<div class="lrow"><span class="gl" data-s="done"></span><div class="col"><span class="t16">sponsypal-forge: an agent finished "Show open pairs"</span><span class="mut">On its own branch, checks and verify passed. Review and merge.</span></div><div class="row"><button class="btn">Merge</button><button class="btn ghost">Review</button></div></div>
<div class="lrow"><span class="gl" data-s="stuck"></span><div class="col"><span class="t16">sponsypal-forge fails verification</span><span class="mut">creators-id-link-proposal, on desktop and phone, 17 hours ago</span></div><button class="btn">See evidence</button></div></div></div>'''
out['11-inbox.html'] = page('Needs you', shell('inbox', inbox_body(), keys=False))

PH = '''body{padding:24px;overflow:auto;height:auto}.phones{display:flex;gap:24px;flex-wrap:wrap}
.ph{width:390px;height:844px;border:1px solid var(--line2);display:flex;flex-direction:column;overflow:hidden;background:var(--bg)}
.ph .top{flex:none;display:flex;align-items:center;gap:10px;height:52px;padding:0 16px;border-bottom:1px solid var(--line)}
.ph .body{flex:1;min-height:0;padding:16px;display:flex;flex-direction:column;gap:14px;overflow:hidden}
.ph .dock{flex:none;padding:12px 16px 18px;border-top:1px solid var(--line)}'''
def phtop(title):
    return f'<div class="top"><span class="brand" style="padding:0"><canvas class="mark" style="width:16px;height:16px"></canvas></span><b class="grow trunc">{title}</b><button class="btn ghost">Menu</button></div>'
out['12-phone.html'] = page('Phone', f'''<div class="phones">
<section class="ph">{phtop('Forge')}<div class="body" style="justify-content:center"><h1 class="disp t24">What are we building?</h1>{composer('Offline captures', hot=True, lit=True, scope=False)}<div class="col gap12 mut"><a class="row" href="#"><span class="gl" data-s="waiting"></span><span class="sp">3 things need you</span></a><span class="row"><span class="gl" data-s="building"></span>2 agents working</span></div></div></section>
<section class="ph">{phtop('Offline capture idea')}<div class="body"><div style="align-self:flex-end;background:var(--s2);border:1px solid var(--line2);padding:10px 12px;max-width:90%">New idea for Systms: captures should work offline and sync later.</div><span class="row t11 sp"><span class="gl" data-s="done"></span>Orchestrator</span><p>It waits in the backlog until you choose.</p>{IDEA.replace('max-width:640px','')}</div><div class="dock">{composer(scope=False, files=FILES.split('</span>\n')[0]+'</span>')}</div></section>
<section class="ph">{phtop('Systms')}<div class="body"><div class="row between"><span class="tag live">Working</span><span class="mut t11">40 of 48 done</span></div><div class="prog">{'<i class="on"></i>'*13}<i class="now"></i><i></i><i></i></div>
<ol style="list-style:none;border:1px solid var(--line)" class="col"><li class="row" style="padding:8px 12px;border-bottom:1px solid var(--line)"><span class="gl" data-s="thinking"></span><b style="width:80px">Lead</b><span class="mut trunc">Re-planning T57</span></li><li class="row" style="padding:8px 12px;border-bottom:1px solid var(--line)"><span class="gl" data-s="building"></span><b style="width:80px">Workers</b><span class="mut trunc">T48 and T55</span></li><li class="row" style="padding:8px 12px;border-bottom:1px solid var(--line);background:rgba(255,90,69,.07);box-shadow:inset 2px 0 0 var(--bad)"><span class="gl" data-s="stuck"></span><b style="width:80px">Verifier</b><span class="bad trunc">T26, T27 stuck</span></li><li class="row" style="padding:8px 12px"><span class="gl" data-s="done"></span><b style="width:80px">main</b><span class="ok">40 merged</span></li></ol>
<nav class="seg"><a class="on">Stuck 2</a><a>Live 3</a><a>To do 3</a><a>Done</a></nav>{card('T26','Capture sheet posts text and offers Undo','stuck','3 of 3 used','bad',stuck=True)}{card('T27','Inbox lists items in three sections','waiting','needs D14','sp',stuck=True)}</div></section>
</div>''', PH)

for n, h in out.items():
    open(n, 'w').write(h)
print(' '.join(out))
