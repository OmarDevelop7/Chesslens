// The page's two scripts talk through one small namespace instead of a scattering of __ globals.
var CLUI=window.CLUI=window.CLUI||{};
window.FG=function(V){
  var MONO='ui-monospace,"SF Mono",SFMono-Regular,Menlo,Consolas,monospace';
  var CSS=`
/* ================= Figma-language chrome, variants A and B ================= */
body.fgA,body.fgB{
  /* ChessLens 4.0 palette (design/TOKENS.md): one dark theme, green accent. */
  --fgc:#0E1511; --fgp:#141C17; --fgk:#1B241E; --fgl:rgba(255,255,255,.08); --fgt:#F2F6F3; --fgm:#9AA89F;
  --fgb:#30D158; --fgh:rgba(255,255,255,.09); --fgmono:${MONO};
  --bg:var(--fgc); --card:var(--fgp); --ink:var(--fgt); --mute:var(--fgm); --line:var(--fgl);
  --chip:var(--fgk); --hov:var(--fgh); --acc:var(--fgb); --acc2:var(--fgb); --danger:#FF6961;
  --sh:none; --e1:none; --e2:none; --e3:none; --hl:0 0 #0000; --hl2:#ffffff0a; --rim:#0000;
  --gr-fill:#ffffff10; --gr-line:#9AA89F; --gr-dot:#F2F6F3; --gr-mid:#ffffff1f; --gr-ring:#0E1511;
  --srf2:var(--fgp); --srf3:var(--fgk); --edge:var(--fgl); --edge-soft:var(--fgl); --edge-strong:rgba(255,255,255,.14);
  --p1a:var(--fgk); --p1b:var(--fgk); --p2a:var(--fgp); --p2b:var(--fgp); --bevel:0 0 #0000; --z1:0 0 #0000; --z2:0 0 #0000;
  --r-2:5px; --r-3:5px;
  font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;
  font-size:11px; line-height:1.35; color:var(--fgt); background:var(--fgc);
  overflow:hidden;
}
html[data-theme="light"] body.fgA,html[data-theme="light"] body.fgB{
  --fgc:#e3e0d1; --fgp:#FFFFFF; --fgk:#F0F0F0; --fgl:#D5CFBD; --fgt:#1E1E1E; --fgm:#6E6E6E;
  --fgh:#ECECEC; --gr-mid:#00000026; --gr-ring:#FFFFFF; --gr-line:#8A8A8A; --gr-dot:#1E1E1E; --gr-fill:#0000000d; --hl2:#00000008; --edge-strong:#C9C9C9;
}
html[dir="rtl"] body.fgA,html[dir="rtl"] body.fgB{font-family:Vazirmatn,"Inter",system-ui,sans-serif}
body.fgA .i,body.fgB .i{stroke-width:1.7}
body.fgA .wrap,body.fgB .wrap{max-width:none;margin:0;padding:0;height:calc(100vh - 40px);overflow:hidden}

/* ---------- top bar ---------- */
body.fgA #hd,body.fgB #hd{height:40px;background:var(--fgp);border-bottom:1px solid var(--fgl);position:relative;z-index:40}
body.fgA #hd .in,body.fgB #hd .in{max-width:none;height:40px;padding:0 10px;gap:10px}
body.fgA .brand,body.fgB .brand{gap:7px;font-size:11.5px;font-weight:600;letter-spacing:.01em;color:var(--fgt)}
body.fgA .brand img,body.fgB .brand img{width:44px;height:44px}
body.fgA .brand b,body.fgB .brand b{font-weight:600;color:var(--fgt)}
body.fgA .fgfile{display:flex;align-items:center;gap:8px;font-size:11.5px;color:var(--fgm);margin-inline-start:4px}
body.fgA .fgfile::before{content:"";width:1px;height:16px;background:var(--fgl)}
body.fgA #lang,body.fgB #lang{margin-inline-start:auto;display:flex;gap:0;background:var(--fgk);border:1px solid var(--fgl);border-radius:5px;padding:1px;box-shadow:none}
body.fgA #lang button,body.fgB #lang button{height:20px;min-width:26px;padding:0 6px;border:0;background:none;color:var(--fgm);font-size:10.5px;font-weight:600;border-radius:4px;box-shadow:none}
body.fgA #lang button.on,body.fgB #lang button.on{background:var(--fgb);color:#fff}
body.fgA .wc,body.fgB .wc{top:0;height:40px;right:8px;gap:0}
body.fgA .wc button,body.fgB .wc button{width:28px;height:28px;border-radius:5px;color:var(--fgm)}
body.fgA .wc button .i,body.fgB .wc button .i{width:13px;height:13px}
/* the window buttons sit at the physical right in both languages, so the header always
   keeps that strip clear; in Arabic the language switch is at the left and never reaches it */
html.desktop:not(.mac) body.fgA #hd .in,html.desktop:not(.mac) body.fgB #hd .in{padding-right:128px}

/* ---------- frame ---------- */

/* ---------- A: icon rail ---------- */
body.fgA .fgRail{background:var(--fgp);border-inline-end:1px solid var(--fgl);display:flex;flex-direction:column;align-items:center;padding:6px 0;gap:2px;min-height:0}
body.fgA .fgRail #nav{display:flex;flex-direction:column;gap:2px;margin:0;flex:none;align-items:center;width:100%}
body.fgA .fgRail #nav button{width:32px;height:32px;padding:0;justify-content:center;border-radius:5px;color:var(--fgm);background:none;position:relative;font-weight:400}
body.fgA .fgRail #nav button span{display:none}
body.fgA .fgRail #nav button .i{width:16px;height:16px}
body.fgA .fgRail #nav button:hover{background:var(--fgh);color:var(--fgt)}
body.fgA .fgRail #nav button.on{color:var(--fgb);background:#30D1581A}
body.fgA .fgRail #nav button.on::before{content:"";position:absolute;inset-inline-start:-6px;top:7px;bottom:7px;width:2px;background:var(--fgb)}

/* ---------- layers panel ---------- */
body.fgA .fgLeft,body.fgB .fgPop{background:var(--fgp);display:flex;flex-direction:column;min-height:0}
body.fgA .fgLeft{border-inline-end:1px solid var(--fgl)}
body.fgA .fgLh,body.fgB .fgPop .fgLh{height:32px;flex:none;display:flex;align-items:center;gap:6px;padding:0 10px;border-bottom:1px solid var(--fgl);font-size:11px;font-weight:600;color:var(--fgt)}
body.fgA .fgLh .i,body.fgB .fgPop .fgLh .i{width:13px;height:13px;color:var(--fgm)}
body.fgA .fgLh .cnt,body.fgB .fgPop .fgLh .cnt{margin-inline-start:auto;font-family:var(--fgmono);font-size:10px;color:var(--fgm)}
body.fgA .fgLh .t::after,body.fgB .fgPop .fgLh .t::after{content:"Moves"}
html[lang="ar"] body.fgA .fgLh .t::after,html[lang="ar"] body.fgB .fgPop .fgLh .t::after{content:"الحركات"}
body.fgA .fgLb,body.fgB .fgPop .fgLb{flex:1;min-height:0;overflow:auto}

/* move list as layer rows */

/* ---------- canvas ---------- */
body.fgA .fgCanvas,body.fgB .fgCanvas{position:relative;background:var(--fgc);background-image:radial-gradient(circle at 1px 1px,#ffffff14 1px,transparent 0);background-size:18px 18px;min-width:0;min-height:0;display:flex;flex-direction:column;overflow:hidden}
html[data-theme="light"] body.fgA .fgCanvas,html[data-theme="light"] body.fgB .fgCanvas{background-image:radial-gradient(circle at 1px 1px,#00000018 1px,transparent 0)}
body.fgA .fgsz,body.fgB .fgsz{position:absolute;bottom:12px;inset-inline-start:14px;font-family:var(--fgmono);font-size:9px;color:var(--fgm);letter-spacing:.03em;z-index:5;pointer-events:none}
body.fgA .fgCanvas #gh{display:flex;flex-wrap:nowrap;align-items:center;gap:10px;height:36px;flex:none;width:100%!important;max-width:none;padding:0 10px;background:var(--fgp);border:0;border-bottom:1px solid var(--fgl);border-radius:0;box-shadow:none;width:auto!important}
body.fgA .fgCanvas #gh .pp{gap:6px}
body.fgA #gh .av,body.fgB #gh .av{width:16px;height:16px;font-size:8px;border-radius:3px;box-shadow:none;background:var(--fgk)!important;color:var(--fgt)!important}
body.fgA .fgCanvas #gh .pp b,body.fgB #gh .pp b{font-size:11.5px;font-weight:600;letter-spacing:0;line-height:1.1}
body.fgA .fgCanvas #gh .pp .mu,body.fgB #gh .pp .mu{font-size:10px;color:var(--fgm);font-family:var(--fgmono)}
body.fgA .fgCanvas #gh .res2{flex-direction:row;align-items:baseline;gap:8px;padding:0;margin:0;min-width:0}
body.fgA .fgCanvas #gh .res2 .rs{font-family:var(--fgmono);font-size:11.5px;font-weight:600}
body.fgA .fgCanvas #gh .res2 small,body.fgB #gh .res2 small{font-size:10px;color:var(--fgm)}
body.fgA .fgCanvas #gh .res2 .op,body.fgB #gh .res2 .op{color:var(--fgm);font-weight:400}
body.fgA .fgCanvas #gh .pp{display:none}
body.fgA .fgCanvas #gh>div:last-child{order:9!important;margin-inline-start:auto}
body.fgA #gh .btn,body.fgB #gh .btn{height:24px;padding:0 8px;font-size:11px;border:1px solid var(--fgl);background:var(--fgk);border-radius:5px;box-shadow:none;gap:5px;font-weight:500}
body.fgA #gh .btn .i,body.fgB #gh .btn .i{width:12px;height:12px}
body.fgB .fgNav{display:flex;align-items:center;gap:2px;margin-inline-start:6px;padding-inline-start:6px;border-inline-start:1px solid var(--fgl)}
body.fgB .fgNav #nav{display:flex;gap:2px;margin:0;flex:none!important;width:auto!important;position:static;inset:auto;background:none;border:0;padding:0;z-index:auto}
body.fgB .fgNav #nav button{width:26px;height:26px;padding:0;justify-content:center;border-radius:5px;color:var(--fgm);background:none;font-weight:400;flex-direction:row}
body.fgB .fgNav #nav button span{display:none}
body.fgB .fgNav #nav button .i{width:15px;height:15px}
body.fgB .fgNav #nav button.on{color:var(--fgb);background:#30D1581A}
body.fgB .fgmb{width:26px;height:26px;display:inline-flex;align-items:center;justify-content:center;border:0;background:none;border-radius:5px;color:var(--fgm);padding:0}
body.fgB .fgmb:hover{background:var(--fgh);color:var(--fgt)}
body.fgB .fgmb .i{width:15px;height:15px}
body.fgB #hd #gh{display:flex;flex-wrap:nowrap;align-items:center;gap:12px;background:none;border:0;box-shadow:none;border-radius:0;padding:0;border-radius:0;box-shadow:none;padding:0;margin:0;width:auto!important;flex:1;min-width:0}
body.fgB #hd #gh>div:last-child{order:0;margin-inline-start:0}
body.fgB #hd #gh .pp{gap:6px}
body.fgB #hd #gh .pp b{font-size:11.5px;font-weight:600}
body.fgB #hd #gh .res2{flex-direction:row;align-items:baseline;gap:8px;padding:0;margin:0;min-width:0}
body.fgB #hd #gh .res2 .rs{font-family:var(--fgmono);font-size:11.5px;font-weight:600}
body.fgB #hd #gh .pp .mu{font-family:var(--fgmono);font-size:10px;color:var(--fgm)}

/* board column: the canvas is the board */

/* The gauge hangs in the margin beside the board, which only exists from 761px up; below that the
   base layout's own narrow treatment applies. */
@media (min-width:861px){
}

/* plates as canvas frame labels */

/* floating tool palette */
body.fgA .fgs,body.fgB .fgs{width:1px;height:16px;background:var(--fgl);margin:0 3px;flex:none}
body.fgB .fgRail #nav{display:flex;gap:2px;margin:0;flex:none;align-items:center}

/* ---------- properties panel ---------- */
body.fgA .fgRight,body.fgB .fgRight{background:var(--fgp);border:0;border-radius:16px;box-shadow:0 1px 2px #0000000d,0 8px 24px #0000000f;display:flex;flex-direction:column;min-height:0;width:401px;flex:none;margin:12px 12px 12px 0;overflow:hidden}

body.fgA #gh .res2 .rs,body.fgB #gh .res2 .rs{white-space:nowrap}
/* accuracy rows */
/* evaluation */
/* classification table */
/* key moments */
/* B: floating move panel */
body.fgB .fgPop{position:absolute;inset-inline-start:16px;top:16px;bottom:16px;width:252px;background:var(--fgp);border:1px solid var(--fgl);border-radius:6px;box-shadow:0 10px 30px #00000073;overflow:hidden;z-index:21}
body.fgB .fgsz{inset-inline-start:auto;inset-inline-end:14px}
body.fgB .fgPop[hidden]{display:none!important}

/* ================= B: the rest of the product, same frame ================= */
body.fgB #v-lib,body.fgB #v-stats,body.fgB #v-board{
  display:block;height:100%;overflow:auto;padding:14px 16px 18px;background:var(--fgc);
  background-image:radial-gradient(circle at 1px 1px,#ffffff14 1px,transparent 0);background-size:18px 18px;
}
html[data-theme="light"] body.fgB #v-home,html[data-theme="light"] body.fgB #v-lib,html[data-theme="light"] body.fgB #v-stats,html[data-theme="light"] body.fgB #v-set,html[data-theme="light"] body.fgB #v-board{
  background-image:radial-gradient(circle at 1px 1px,#00000018 1px,transparent 0)}
body.fgB .card,body.fgB .impcard,body.fgB #stc,body.fgB #setc,body.fgB #bpanel{background:var(--fgp);border:1px solid var(--fgl);border-radius:6px;box-shadow:none;padding:0;overflow:hidden}
body.fgB #v-board #ln2{display:none}
body.fgB #v-board .gm{margin-inline-start:284px}
body.fgB #bpanel{position:absolute;inset-inline-start:16px;top:16px;bottom:16px;width:252px;border-radius:6px;box-shadow:0 10px 30px #00000073;z-index:21;overflow:auto}
body.fgB .card+.card{margin-top:12px}
body.fgB h2{font-size:15px;font-weight:600;letter-spacing:-.01em;margin:0}
body.fgB h3{display:flex;align-items:center;gap:6px;margin:0;padding:9px 12px;font-size:11px;font-weight:600;color:var(--fgt);border-bottom:1px solid var(--fgl);background:none}
body.fgB h3 .i{width:13px;height:13px;color:var(--fgm)}
body.fgB h3 .mu{font-weight:400;color:var(--fgm);font-family:var(--fgmono);font-size:10px}
body.fgB h4{margin:14px 12px 6px;font-size:9.5px;font-weight:600;letter-spacing:.07em;text-transform:uppercase;color:var(--fgm)}
body.fgB p.mu,body.fgB .mu{font-size:10.5px;color:var(--fgm)}
body.fgB .card>p,body.fgB .card>div,body.fgB .card>.row,body.fgB .card>.grid2{padding-inline:12px}
body.fgB .card>p{margin:8px 0}
body.fgB .card>.row{margin:10px 0}
body.fgB #v-home .hero{display:none}
body.fgB .hero{padding:0 0 14px;gap:10px}
body.fgB .hero img{width:34px;height:34px}
body.fgB .hero .sub{font-size:11px;color:var(--fgm);margin-top:3px!important}
body.fgB .grid2.home2{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px;align-items:start;padding:0}
body.fgB .home2>.card+.card{margin-top:0}
body.fgB .card>h3+*{padding-inline:12px}
body.fgB .card>h3~p.mu{padding-inline:12px}
body.fgB input,body.fgB textarea,body.fgB select{height:24px;border:1px solid var(--fgl);border-radius:5px;background:var(--fgk);color:var(--fgt);font-size:11px;padding:0 7px;box-shadow:none}
body.fgB textarea{height:auto;min-height:96px;padding:6px 7px;line-height:1.5;font-family:var(--fgmono);font-size:10.5px}
body.fgB .btn{height:24px;padding:0 8px;font-size:11px;font-weight:500;border:1px solid var(--fgl);background:var(--fgk);border-radius:5px;box-shadow:none;gap:5px}
body.fgB .btn .i{width:13px;height:13px}
body.fgB .btn.pri{background:var(--fgb);border-color:var(--fgb);color:#fff}
body.fgB .seg{display:inline-flex;gap:0;background:var(--fgk);border:1px solid var(--fgl);border-radius:5px;padding:1px}
body.fgB .seg button{height:20px;padding:0 8px;font-size:10.5px;font-weight:500;border:0;background:none;color:var(--fgm);border-radius:4px;box-shadow:none}
body.fgB .seg button.on{background:var(--fgp);color:var(--fgt);box-shadow:0 0 0 1px var(--fgl)}
/* library: one list, hairline rows, no cards */
body.fgB #v-lib .card{width:auto;max-width:none;margin:0}
body.fgB #v-lib .card>h3{display:none}
body.fgB #v-lib .card>.row{margin:12px 12px 0}
body.fgB #v-lib .card>p.mu{padding:8px 12px 12px}
body.fgB #v-lib .rc .t{text-align:start}
body.fgB #v-lib .rc .m{text-align:start}
body.fgB #v-lib .rc .a{justify-content:flex-start}
body.fgB #v-lib .rc{grid-template-rows:auto auto auto;padding:9px 12px}
body.fgB #v-lib .rc .t{grid-column:1;grid-row:1}
body.fgB #v-lib .rc .m{grid-column:1;grid-row:2;margin-top:2px}
body.fgB #v-lib .rc .a{grid-column:1;grid-row:3;margin-top:5px}
body.fgB #v-lib .rc>*:last-child{grid-column:2;grid-row:1/4;align-self:center}
body.fgB #v-lib .row{padding-inline:12px}
body.fgB #lib{display:block;padding:0;direction:ltr}
body.fgB #v-lib .rc,body.fgB .rc{display:grid;grid-template-columns:minmax(0,1fr) 24px;gap:2px 12px;align-items:center;padding:8px 12px;text-align:start;direction:ltr;border:0;border-bottom:1px solid var(--fgl);border-radius:0;background:none;box-shadow:none;transform:none}
body.fgB .rc:hover{background:var(--fgh);transform:none;box-shadow:none}
body.fgB .rc .t{font-size:11.5px;font-weight:600;padding:0;line-height:1.3}
body.fgB .rc .m{font-size:10.5px;color:var(--fgm);margin-top:2px;font-family:var(--fgmono)}
body.fgB .rc .a{grid-column:1/-1;margin:0;padding:0;border:0;gap:10px;font-size:10.5px}
body.fgB .rc .a b{background:none;border:0;box-shadow:none;padding:0;font-family:var(--fgmono);font-weight:600;font-size:10.5px;color:var(--fgt)}
/* stats */
body.fgB .st4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:0;padding:0}
body.fgB .st4>div{padding:12px;border:0;border-bottom:1px solid var(--fgl);border-inline-end:1px solid var(--fgl);border-radius:0;background:none;text-align:start}
body.fgB .st4>div strong{font-family:var(--fgmono);font-size:18px;font-weight:600;letter-spacing:-.02em}
body.fgB .st4>div .mu,.fgB .st4>div span{font-size:9.5px;letter-spacing:.04em;text-transform:uppercase;color:var(--fgm)}
body.fgB .wdlrow{display:flex;gap:14px;padding:10px 12px;border-bottom:1px solid var(--fgl);font-size:11px}
body.fgB .wdlrow i{filter:grayscale(1);opacity:.65}
body.fgB .grp2{border-radius:0;box-shadow:none;border-bottom:1px solid var(--fgl)}
/* settings */
body.fgB .set{display:block;padding:0}
body.fgB .set .card,body.fgB .set>div{background:var(--fgp);border:1px solid var(--fgl);border-radius:6px;margin-bottom:12px;overflow:hidden}
body.fgB .set h3{border-bottom:1px solid var(--fgl)}
body.fgB .kb{display:grid;grid-template-columns:150px minmax(0,1fr);gap:8px 12px;padding:8px 12px;border-bottom:1px solid var(--fgl);align-items:center;font-size:11px}
/* free board view keeps the canvas treatment */
body.fgB #v-board{display:block;padding:0;background:var(--fgc)}
body.fgB #v-board .gm{display:block;margin:0 16px;height:calc(100vh - 40px)}
body.fgB #v-board .gm>div:first-child{display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;padding:0 0 52px}
body.fgB #v-board .gm>.card{display:none}
body.fgB #v-board .bw{position:relative;display:block;padding:0;margin:0;background:none;border:0;border-radius:0;box-shadow:none;outline:1px solid #ffffff1a;width:min(calc(100dvh - 240px),100%)!important;max-width:100%}
body.fgB #v-board .bwrap{width:100%;padding:0;background:none;border:0;box-shadow:none}
body.fgB #v-board .bwrap::before{content:none}
body.fgB #v-board .bd{width:100%;border-radius:2px;box-shadow:0 0 0 1px #00000073,0 2px 10px #0000004d}
body.fgB #v-board .eb{position:absolute;inset-inline-start:-17px;top:0;bottom:0;left:auto;width:6px;border-radius:2px;background:#171717;border:1px solid var(--fgl);box-shadow:none}
html[dir="ltr"] body.fgB #v-board .eb{left:-17px;right:auto}
body.fgB #v-board .ebt{display:none}
body.fgB #v-board .ctl{position:absolute;bottom:12px;left:50%;transform:translateX(-50%);display:flex;gap:2px;padding:4px;background:var(--fgk);border:1px solid var(--fgl);border-radius:6px;box-shadow:0 6px 20px #00000059;width:max-content;margin:0}
body.fgB #v-board .ctl .btn{width:28px;height:28px;min-width:0;flex:none;padding:0;border:0;background:none;border-radius:5px;color:var(--fgt)}
body.fgB #v-board .ctl .btn .i{width:16px;height:16px}
body.fgB #v-board #ln2{display:none}
body.fgB #v-board .gm{margin-inline-start:284px}
body.fgB #bpanel{position:absolute;inset-inline-start:16px;top:16px;bottom:16px;width:252px;background:var(--fgp);border:1px solid var(--fgl);border-radius:6px;box-shadow:0 10px 30px #00000073;z-index:21;overflow:auto}
body.fgB:not(.game-open) #hd #gh{display:none}

body.fgB .btn.pri,body.fgB #save,body.fgB .btn.pri:hover{background:var(--fgb)!important;border-color:var(--fgb)!important;color:#fff!important}
body.fgB .set input:checked,body.fgB .set .sw,body.fgB .set .tg{background:var(--fgb)!important;border-color:var(--fgb)!important}
body.fgB #stc i,body.fgB #stc .bar i{filter:grayscale(1);opacity:.7}
body.fgB input[type=range]::-webkit-slider-thumb{background:#fff;border-color:var(--fgl)}
body.fgB .set .seg button.on{background:var(--fgb);color:#fff;box-shadow:none}

/* ================= B: every region says what it is ================= */
body.fgB .fgHead{display:flex;align-items:flex-end;gap:10px;padding:2px 2px 12px;max-width:1180px}
body.fgB .fgHead .t{font-size:15px;font-weight:600;color:var(--fgt);letter-spacing:-.01em;line-height:1.2}
body.fgB .fgHead .s{font-size:11px;color:var(--fgm);margin-top:3px}
body.fgB .fgHead .c{margin-inline-start:auto;font-family:var(--fgmono);font-size:10px;color:var(--fgm);border:1px solid var(--fgl);border-radius:4px;padding:2px 7px;background:var(--fgp)}
body.fgB .fgHead .t::after{content:attr(data-en)}
body.fgB .fgHead .s::after{content:attr(data-sen)}
body.fgB .fgHead .c::after{content:attr(data-cen)}
html[lang="ar"] body.fgB .fgHead .t::after{content:attr(data-ar)}
html[lang="ar"] body.fgB .fgHead .s::after{content:attr(data-sar)}
html[lang="ar"] body.fgB .fgHead .c::after{content:attr(data-car)}
/* section captions in the properties panel */
/* the moves card footer */
body.fgB .fgPop .fgLb::after,body.fgA .fgLeft .fgLb::after{content:"Click a move to jump to it";display:block;padding:8px 10px;border-top:1px solid var(--fgl);font-size:9.5px;color:var(--fgm);font-family:Inter,system-ui,sans-serif}
html[lang="ar"] body.fgB .fgPop .fgLb::after,html[lang="ar"] body.fgA .fgLeft .fgLb::after{content:"اضغط على أي نقلة تروح لها"}
/* rows never clip: the eval gives way first */
body.fgB .fgPop{width:264px}
/* narrow: the game strip comes back as a second row of the top bar */
@media (max-width:860px){
  body.fgB #hd{height:auto}
  body.fgB #hd .in{flex-wrap:wrap;height:auto;padding:5px 8px 4px;row-gap:4px}
  body.fgB #hd #gh{display:flex;flex-basis:100%;order:9;height:22px;padding:0;margin:0;border-top:1px solid var(--fgl);width:100%!important;gap:8px}
  body.fgB #hd #gh .res2 small{font-size:9px}
  body.fgB #hd #gh .op{display:none}
  body.fgB .wrap{height:calc(100vh - 72px)}
}


/* home recent cards: four facts, four fixed places, nothing touching */
body.fgB #recent{gap:10px;align-items:stretch;grid-template-columns:repeat(3,minmax(0,1fr))}
body.fgB #recent .rcw{min-width:0;display:flex}
body.fgB #recent .rc{display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-rows:auto auto 1fr;gap:2px 10px;padding:10px 12px;height:100%;min-height:84px;overflow:hidden;background:var(--fgp);border:1px solid var(--fgl);border-radius:6px;box-shadow:none;transform:none}
body.fgB #recent .rc:hover{transform:none;box-shadow:none;background:var(--fgh)}
body.fgB #recent .rc .t{grid-column:1;grid-row:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11.5px;font-weight:600;padding:0}
body.fgB #recent .rc .m{grid-column:1;grid-row:2;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10px;color:var(--fgm);font-family:var(--fgmono);margin:0}
body.fgB #recent .rc .a{grid-column:1/-1;grid-row:3;align-self:end;margin:6px 0 0;padding:0;border:0;display:flex;gap:12px;min-width:0}
body.fgB #recent .rc .a b{background:none;border:0;box-shadow:none;padding:0;font-family:var(--fgmono);font-size:10px;font-weight:600;color:var(--fgt)}
body.fgB #recent .rc .m2{grid-column:2;grid-row:1/3;display:flex;flex-direction:column;align-items:flex-end;gap:1px;font-family:var(--fgmono);font-size:9.5px;color:var(--fgm);white-space:nowrap;line-height:1.35}
body.fgB #recent .rc .m2 .r{color:var(--fgt);font-weight:600;font-size:10px}
body.fgB .fgsz{white-space:nowrap;inset-inline-end:14px;inset-inline-start:auto;max-width:calc(100% - 28px);overflow:hidden;text-overflow:ellipsis}
@media (max-width:860px){body.fgB .fgsz{display:none}}

/* narrow */
@media (max-width:860px){
  body.fgA .fgRail{grid-row:1;grid-column:1;flex-direction:row;justify-content:center;gap:2px;border-inline-end:0;border-bottom:1px solid var(--fgl);padding:0;height:40px;overflow:hidden}
  body.fgA .fgRail #nav{flex-direction:row;width:auto;position:static;inset:auto;z-index:auto;background:none;border:0;padding:0;margin:0;justify-content:center;gap:4px;flex:1}
  body.fgA .fgRail #nav button{width:34px;height:34px;flex-direction:row;padding:0;font-size:11px}
  body.fgA .fgRail #nav button.on::before{display:none}
  body.fgA .fgCanvas{grid-row:2;grid-column:1}
  body.fgA .fgLeft{grid-row:3;grid-column:1;display:flex;border-inline-end:0;border-top:1px solid var(--fgl);min-height:0}
  body.fgA .fgRight{display:none}
  body.fgB .fgCanvas{grid-row:1;grid-column:1}
  body.fgB .fgPop{grid-row:2;grid-column:1;position:static;inset:auto;width:auto;max-height:none;border:0;border-top:1px solid var(--fgl);border-radius:0;box-shadow:none;background:var(--fgp);overflow:hidden}
  /* The analysis panels are the point of the game screen. Below 761 they stack under the board
     and the game view scrolls to them, instead of the column being removed. Scoped to the game
     view being open so the board editor's own narrow layout is untouched. */
  /* The board screen ends where its content ends, not at a fixed window height: a fixed box left
     a hole between the graph and the dock, and pushed the panels a whole screen further down. */
  body.fgB.game-open .fgRight{display:flex!important;width:100%!important;border-inline-start:0!important;border-top:1px solid var(--fgl)!important;min-height:360px!important}
  body.fgA .fgCanvas #gh{height:32px}
  /* the dock is in the flow at this width, so the column no longer reserves space for it */
  body.fgB .grid2.home2{grid-template-columns:minmax(0,1fr)}
  body.fgB .fgHead{flex-wrap:wrap;row-gap:2px;padding:0 2px 8px}
  body.fgB .fgHead .t{font-size:13px;white-space:nowrap}
  body.fgB .fgHead .s{flex-basis:100%;font-size:10px;margin-top:0}
  body.fgB .fgHead .c{display:none}
  body.fgB #recent{grid-template-columns:repeat(2,minmax(0,1fr))}
  body.fgB #v-lib .rc{grid-template-columns:minmax(0,1fr)}
  body.fgB #v-lib .rc .t{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  body.fgB #v-lib .rc>*:last-child{grid-column:1/-1;grid-row:4;align-self:start;justify-content:flex-start;flex-wrap:wrap;gap:10px;margin-top:4px}
}

/* ===================== Apple pass: one token set, light is the default ===================== */
body.fgA,body.fgB{
  --fgc:#F2F2F7; --fgp:#FFFFFF; --fgk:#EFEFF4; --fgl:#E1E1E6; --fgt:#1D1D1F; --fgm:#6E6E73;
  --fgh:#EDEDF2; --fgb:#25A84C; --danger:#FF3B30;
  --fgpop:0 0 0 .5px #00000014,0 10px 34px #0000001f;
  --fgbar:#FFFFFFB8; --fgpopbg:#FCFCFDD9;
  --bg:var(--fgc); --card:var(--fgp); --ink:var(--fgt); --mute:var(--fgm); --line:var(--fgl);
  --chip:var(--fgk); --hov:var(--fgh); --acc:#25A84C; --acc2:#25A84C;
  --gr-line:#C7C7CC; --gr-dot:#1D1D1F; --gr-fill:#0000000d; --gr-mid:#00000029; --gr-ring:#FFFFFF;
  --edge:#E1E1E6; --edge-soft:#E9E9EE; --edge-strong:#C7C7CC; --srf2:#FFFFFF; --srf3:#F7F7FA;
  --r-2:6px; --r-3:8px;
  font-family:"Inter",-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;
  font-size:12px; line-height:1.4; letter-spacing:-.006em;
  -webkit-font-smoothing:antialiased; color:var(--fgt); background:var(--fgc);
}
html[data-theme="dark"] body.fgA,html[data-theme="dark"] body.fgB{
  --fgc:var(--color-bg-base); --fgp:var(--color-surface-solid); --fgk:var(--color-surface-raised); --fgl:var(--color-surface-border); --fgt:var(--color-text-primary); --fgm:var(--color-text-secondary);
  --fgh:var(--color-control-fill); --fgb:var(--color-accent); --danger:var(--color-danger);
  --fgpop:0 0 0 .5px #FFFFFF14,0 12px 36px #00000073;
  --fgbar:#0E1511D9; --fgpopbg:#1B221EE0;
  --edge:var(--color-surface-border); --edge-soft:var(--color-row-divider); --edge-strong:rgba(255,255,255,.14); --srf2:var(--color-surface-solid); --srf3:var(--color-surface-raised);
  --gr-line:#8E8E93; --gr-dot:#F5F5F7; --gr-fill:#FFFFFF12; --gr-mid:#FFFFFF26; --gr-ring:#1C1C1E;
}
html[dir="rtl"] body.fgA,html[dir="rtl"] body.fgB{font-family:Vazirmatn,"Inter",system-ui,sans-serif;letter-spacing:0}

/* chrome: one hairline weight, no uppercase, quiet surfaces */
body.fgA #hd,body.fgB #hd{height:52px;background:var(--fgbar);-webkit-backdrop-filter:saturate(180%) blur(20px);backdrop-filter:saturate(180%) blur(20px);border-bottom:.5px solid var(--fgl);box-shadow:none}
body.fgA #hd .in,body.fgB #hd .in{height:52px;padding:0 16px;gap:12px}
body.fgA .wrap,body.fgB .wrap{height:calc(100vh - 52px)}
body.fgA .brand,body.fgB .brand{font-size:13px;font-weight:600;letter-spacing:-.012em;gap:8px}
body.fgA .brand img,body.fgB .brand img{width:44px;height:44px;border-radius:0}
body.fgA .brand b,body.fgB .brand b{font-weight:600}
body.fgA .fgfile,body.fgB .fgfile{font-size:12px;color:var(--fgm);gap:10px}
body.fgA .fgfile::before,body.fgB .fgfile::before{height:18px;background:var(--fgl)}
/* segmented control */
body.fgA #lang,body.fgB #lang{background:#7878801F;border:0;border-radius:8px;padding:2px;gap:2px;box-shadow:none}
body.fgA #lang button,body.fgB #lang button{height:24px;min-width:30px;padding:0 8px;border:0;background:none;color:var(--fgt);font-size:11px;font-weight:500;letter-spacing:0;border-radius:6px;box-shadow:none;opacity:.75}
body.fgA #lang button.on,body.fgB #lang button.on{background:var(--fgp);color:var(--fgt);opacity:1;box-shadow:0 1px 3px #0000001f,0 0 0 .5px #0000000f;font-weight:600}
html[data-theme="dark"] body.fgA #lang button.on,html[data-theme="dark"] body.fgB #lang button.on{background:#636366;color:#fff;box-shadow:0 1px 3px #00000040}
body.fgA .wc,body.fgB .wc{height:52px;right:12px;gap:2px}
body.fgA .wc button,body.fgB .wc button{width:32px;height:32px;border-radius:7px;color:var(--fgm)}
body.fgA .wc button:hover,body.fgB .wc button:hover{background:#7878801F;color:var(--fgt)}
body.fgA .wc button .i,body.fgB .wc button .i{width:14px;height:14px}
body.fgA .i,body.fgB .i{stroke-width:1.6}

/* the canvas: no dot grid, no panel tint */
body.fgB #v-lib,body.fgB #v-stats,body.fgB #v-board{background-image:none;background:var(--fgc);padding:24px 24px 28px}
body.fgA .fgCanvas,body.fgB .fgCanvas{background:var(--fgc);background-image:none;flex:1;min-width:0}
body.fgA .fgLeft,body.fgB .fgLeft{background:var(--fgp);border-inline-end:.5px solid var(--fgl)}
body.fgA .fgRight,body.fgB .fgRight{background:var(--fgp);border-inline-start:.5px solid var(--fgl)}

/* floating cards: translucency, hairline, soft shadow, 12pt corners */
body.fgB .fgPop{background:var(--fgpopbg);-webkit-backdrop-filter:saturate(180%) blur(24px);backdrop-filter:saturate(180%) blur(24px);border:.5px solid var(--fgl);border-radius:12px;box-shadow:var(--fgpop)}
body.fgA .fgs,body.fgB .fgs{height:22px;background:var(--fgl)}
html[dir="rtl"] body.fgB .fgPop{inset-inline-start:auto;inset-inline-end:16px}

/* titles: sentence case, real weight, no tracking-out */
body.fgB .fgHead{padding:0 0 20px;align-items:baseline;gap:12px}
body.fgB .fgHead .t{font-size:17px;font-weight:600;letter-spacing:-.022em;line-height:1.25}
body.fgB .fgHead .s{font-size:12px;color:var(--fgm);margin-top:2px;letter-spacing:0}
body.fgB .fgHead .c{font-family:var(--fgmono);font-size:11px;color:var(--fgm);border:0;background:none;padding:0}
body.fgB .card,body.fgA .card{background:var(--fgp);border:.5px solid var(--fgl);border-radius:12px;box-shadow:none}
body.fgB .card>h3,body.fgB h3,body.fgB .sec h3{text-transform:none;letter-spacing:-.01em;font-size:11px;font-weight:600;color:var(--fgm)}
body.fgB .hero{display:none}
/* home */
body.fgB .grid2.home2{gap:16px}
body.fgB #recent{gap:12px}
body.fgB #recent .rc{background:var(--fgp);border:.5px solid var(--fgl);border-radius:12px;box-shadow:none;padding:12px 14px;min-height:88px}
body.fgB #recent .rc:hover{background:var(--fgh);box-shadow:none}
body.fgB #recent .rc .t{font-size:12.5px;font-weight:600;letter-spacing:-.01em}
body.fgB #recent .rc .m{font-size:11px;color:var(--fgm)}
body.fgB #recent .rc .m2{font-size:10px;color:var(--fgm)}
body.fgB #recent .rc .m2 .r{font-size:11px}
body.fgB #recent .rc .a b{font-size:10.5px;color:var(--fgm);font-weight:500}
body.fgB #recent .rc .a b::before{content:"";display:inline-block;width:5px;height:5px;border-radius:50%;background:var(--fgm);opacity:.45;margin-inline-end:5px;vertical-align:1px}
/* library rows */
body.fgB #v-lib .rc,body.fgB .rc{padding:14px 16px;gap:4px 14px;border-bottom:.5px solid var(--fgl)}
body.fgB .rc .t{font-size:12.5px;font-weight:600;letter-spacing:-.01em}
body.fgB .rc .m{font-size:11px;color:var(--fgm)}
body.fgB .rc .a b{font-size:11px;color:var(--fgm);font-weight:500}
/* inputs and buttons */
body.fgA input,body.fgB input,body.fgA select,body.fgB select,body.fgA textarea,body.fgB textarea{background:var(--fgp);border:.5px solid var(--fgl);border-radius:8px;color:var(--fgt);font-family:inherit;font-size:12px;padding:8px 10px;box-shadow:inset 0 1px 2px #00000008}
body.fgA input:focus,body.fgB input:focus,body.fgB textarea:focus,body.fgA textarea:focus{outline:none;border-color:var(--fgb);box-shadow:0 0 0 3px #25A84C29}
html[data-theme="dark"] body.fgA input:focus,html[data-theme="dark"] body.fgB input:focus,html[data-theme="dark"] body.fgB textarea:focus,html[data-theme="dark"] body.fgA textarea:focus{box-shadow:0 0 0 3px #30D15840}
body.fgA .btn,body.fgB .btn{height:32px;padding:0 14px;border-radius:8px;border:.5px solid var(--fgl);background:var(--fgp);color:var(--fgt);font-size:12px;font-weight:500;letter-spacing:-.005em;box-shadow:0 1px 2px #0000000a;text-transform:none}
body.fgA .btn:hover,body.fgB .btn:hover{background:var(--fgh)}
body.fgA .btn.pri,body.fgB .btn.pri,body.fgA .btn.primary,body.fgB .btn.primary,body.fgA .btn.accent,body.fgB .btn.accent{background:var(--fgb);border-color:transparent;color:#fff;font-weight:600;box-shadow:0 1px 2px #25A84C33}
/* one accent only: kill every other saturated colour in the chrome */
body.fgA .bdg,body.fgB .bdg,body.fgB #p-mv .r>*:not(.n),body.fgB #p-mv .r img{filter:grayscale(1)}
body.fgA .bdg,body.fgB .bdg{opacity:.55}
body.fgA .av,body.fgB .av{background:#78788024!important;color:var(--fgt)!important;border:0;border-radius:4px;font-weight:600}
/* properties panel: hairline separators, sentence-case section labels */

/* moves card */
/* stats + settings */
body.fgB .st4>div{padding:16px;border-bottom:.5px solid var(--fgl);border-inline-end:.5px solid var(--fgl)}
body.fgB .st4>div strong{font-size:22px;font-weight:600;letter-spacing:-.03em}
body.fgB .st4>div .mu,body.fgB .st4>div span{text-transform:none;letter-spacing:0;font-size:11px;color:var(--fgm)}
body.fgB .kb{grid-template-columns:160px minmax(0,1fr);gap:8px 16px;padding:12px 16px;border-bottom:.5px solid var(--fgl);font-size:12px}
/* narrow: 44px hit targets, 8pt rhythm */
@media (max-width:860px){
  body.fgA #hd,body.fgB #hd{height:56px}
  body.fgA #hd .in,body.fgB #hd .in{height:56px;padding:0 12px;gap:8px}
  body.fgA .wrap,body.fgB .wrap{height:calc(100vh - 56px)}
  body.fgB #v-lib,body.fgB #v-stats,body.fgB #v-board{padding:16px 16px 24px}
  body.fgA .btn,body.fgB .btn{height:44px;padding:0 16px}
  body.fgA #lang,body.fgB #lang{margin-inline-end:78px}
  body.fgA .brand b,body.fgB .brand b,body.fgA .fgfile,body.fgB .fgfile{display:none}
  body.fgB .fgHead{padding:0 0 16px}
  body.fgB .fgHead .t{font-size:15px}
  body.fgB #recent .rc{padding:12px}
}

/* pass 2: collisions found in review */
body.fgB .fgCanvas:has(.fgPop[hidden]) .gm{margin-inline-start:16px;margin-inline-end:16px}
html[dir="rtl"] body.fgB .fgCanvas:has(.fgPop[hidden]) .gm{margin:0 16px}
body.fgB .phead{display:none}
body.fgB #v-stats strong{font-size:28px;font-weight:600;letter-spacing:-.025em}
body.fgB #v-lib .rc{grid-template-columns:minmax(0,1fr) auto}
body.fgB #v-lib .rc>.a{grid-column:2!important;grid-row:1/4!important;align-self:center;justify-content:flex-end;flex-wrap:nowrap;gap:8px;padding:0!important;width:auto}
body.fgB #v-lib .rc>.a b{background:var(--fgk)!important;border:0!important;border-radius:6px!important;padding:4px 8px!important;font-size:10.5px!important;font-weight:500!important;color:var(--fgm)!important;box-shadow:none!important;white-space:nowrap}
body.fgB #v-set .sgrp>div:first-child,body.fgB #v-set .sgrp h3,body.fgB #v-set .sgrp h4{text-transform:none!important;letter-spacing:-.005em!important;font-size:11px!important;font-weight:600!important;color:var(--fgm)!important}
@media (max-width:860px){
  body.fgB #v-lib .rc{display:flex!important;flex-direction:column!important;align-items:flex-start!important;padding:14px 16px!important;overflow:hidden!important}
  body.fgB #v-lib .rc>*{width:100%!important;max-width:100%!important;box-sizing:border-box!important}
  body.fgB #v-lib .rc>.a{display:flex!important;justify-content:flex-start!important;flex-wrap:wrap!important;gap:6px!important;padding:8px 0 0!important;margin:0!important}
  body.fgB #v-lib .rc>.a b{flex:0 1 auto!important;max-width:none!important;overflow:visible!important;text-overflow:clip!important;white-space:nowrap!important;font-size:9.5px!important;padding:3px 6px!important;letter-spacing:-.01em!important}
  body.fgB #v-stats strong{font-size:28px!important}
}

/* pass 3 */

@media (max-width:860px){
}

/* --- palette column, scrolling editor at narrow, one-row header (kept in step with the static copy) --- */
@media (min-width:861px){
  body.fgB #v-board .gm{display:flex!important;flex-direction:row!important;align-items:flex-start!important;
    gap:16px!important;width:100%!important;max-width:100%!important;margin:0!important;padding:16px!important;
    box-sizing:border-box!important;height:auto!important;max-height:calc(100dvh - 40px)!important}
  body.fgB #v-board .gm>div:first-child{flex:1 1 auto!important;min-width:0!important;width:auto!important;
    height:auto!important;padding:0!important;display:flex!important;flex-direction:column!important;
    align-items:center!important;justify-content:center!important}
  body.fgB #v-board .gm>.card{display:flex!important;order:-1!important;flex:0 0 264px!important;width:264px!important;
    height:auto!important;max-height:calc(100dvh - 157px)!important;margin:0!important;position:static!important;inset:auto!important;
    overflow:auto!important;border-radius:6px!important}
}
@media (max-width:860px){
  body.fgB #v-board{overflow-y:auto!important;overflow-x:hidden!important}
  body.fgB #v-board .gm{height:auto!important;min-height:0!important;padding-bottom:20px!important}
  body.fgB #v-board .gm>div:first-child{height:auto!important}
}
@media (max-width:860px){
  body.fgA #hd .in,body.fgB #hd .in{flex-wrap:nowrap!important;gap:6px!important;overflow:hidden!important}
  body.fgA .brand,body.fgB .brand{flex:0 0 auto!important}
  body.fgA .fgNav,body.fgB .fgNav{flex:0 0 auto!important;min-width:0!important;margin-inline-start:0!important;padding-inline-start:4px!important}
  body.fgA .fgNav #nav button,body.fgB .fgNav #nav button{width:24px!important;height:24px!important}
  body.fgA #lang,body.fgB #lang{margin-inline-start:auto!important;flex:0 0 auto!important}
  body.fgA #lang button,body.fgB #lang button{min-width:22px!important;padding:0 4px!important;font-size:10px!important}
}
/* A panel that is not the open tab is not laid out. Without this the hidden Moves panel keeps
   its box and takes half the card, squeezing the Summary tab into the top of it. This sits at
   the end of the sheet, and repeats the attribute, to beat the display:block!important above. */
/* Narrow windows stack the column, so a dock pinned to the bottom of the window leaves a hole
   between the graph strip and itself. In the stack it sits right under the board. */
@media (max-width:860px){
  /* the board takes --bw plus its coordinate gutter at this width; the strip follows the board */
}
/* In the stack the canvas is content-sized, so the column must be too: height:100% against an
   auto-height parent left 58px of dead space above the dock. */
@media (max-width:860px){
  /* the dock stays reachable while the board screen scrolls, and never floats over the panel */
}
/* 861-960 is one column that scrolls, exactly like the stack below 861: the side rail has no
   room for a board and a panel side by side, and keeping it pushed the board past the canvas. */
@media (min-width:861px) and (max-width:1070px){
  body.fgB.game-open .fgRight{display:flex!important;position:static!important;inset:auto!important;width:100%!important;max-height:none!important;border-inline-start:0!important;border-top:1px solid var(--fgl)!important}
  /* the board is height-bound at these widths, so the column is narrower than the window: centre
     it, or the board sits against the left edge with the dock floating over the empty half. */
  /* the dock is placed at the foot of the canvas, so the column keeps room for it */
}
`;
  document.body.classList.remove('fgA','fgB'); document.body.classList.add('fg'+V);
  var old=document.getElementById('fgcss'); if(old)old.remove();
  var st=document.createElement('style'); st.id='fgcss'; st.textContent=CSS; document.head.appendChild(st);
  var $=function(s,r){return (r||document).querySelector(s)};
  function el(t,c,p){var e=document.createElement(t); if(c)e.className=c; if(p)p.appendChild(e); return e}

  var vg=$('#v-game'), gm=$('#v-game .gm'), gh=$('#gh'), nav=$('#nav'), hd=$('#hd'), hdin=$('#hd .in');
  var ctl0=document.querySelector('#ctl');
  if(ctl0){if(!CLUI.ctl0)CLUI.ctl0=[].slice.call(ctl0.children);else ctl0.replaceChildren.apply(ctl0,CLUI.ctl0);}
  var tabs=$('#tabs'), psum=$('#p-sum'), pmv=$('#p-mv'), ctl=$('#ctl');
  // Held once on CLUI: after the first rebuild these two live inside the column this function
  // throws away, and a querySelector cannot find a node that is already detached.
  if(!CLUI.panels)CLUI.panels={mis:$('#p-mis'),tl:$('#p-tl')};
  var pmis=CLUI.panels.mis||$('#p-mis'), ptl=CLUI.panels.tl||$('#p-tl');
  CLUI.panels.mis=pmis;CLUI.panels.tl=ptl;
  var brand=$('#hd .brand');
  // clear previous scaffolding
  ['.fgRail','.fgLeft','.fgCanvas','.fgRight','.fgPop','.fgfile','#fgmv','.fgs','#nav','.fgNav'].forEach(function(s){document.querySelectorAll(s).forEach(function(e){e.remove()})});
  var cc=document.querySelector('#ctl');if(cc)[...cc.children].forEach(function(e){if(!e.dataset.a&&e.id!=='anclr')e.remove()});

  var rail=el('div','fgRail'), left=el('div','fgLeft'), canvas=el('div','fgCanvas'), right=el('div','fgRight');
  var narrow=innerWidth<=860;
  var head=function(pop){var h=el('div','fgLh',pop||null);var i=document.createElementNS('http://www.w3.org/2000/svg','svg');i.setAttribute('class','i');var u=document.createElementNS('http://www.w3.org/2000/svg','use');u.setAttribute('href','#i-list-checks');i.appendChild(u);h.appendChild(i);var t=el('span','t',h);var c=el('span','cnt',h);c.textContent=pmv.querySelectorAll('.r').length;return h};
  var body=el('div','fgLb');
  var div=function(){return el('span','fgs')};
  // group separators inside the palette: after the clear button, after the four transport keys, after flip
  function groups(){
    var s=$('#ctl [data-a="s"]'), f=$('#ctl [data-a="f"]');
    if(s&&s.previousElementSibling&&!s.previousElementSibling.classList.contains('fgs'))s.parentNode.insertBefore(div(),s);
    if(f&&f.nextElementSibling&&!f.nextElementSibling.classList.contains('fgs'))f.parentNode.insertBefore(div(),f.nextElementSibling);
  }

  // The 4.0 game screen (design/html/Game*.html) builds its own layout in app/game.css, so the
  // frame leaves its nodes where they are.
  var gv4=!!document.querySelector('#v-game .gvbody');
  if(gv4){}else if(V==='A'){
    vg.appendChild(rail); vg.appendChild(left); vg.appendChild(canvas); vg.appendChild(right);
    rail.appendChild(nav);
    var file=el('span','fgfile');var pp=gh.querySelectorAll('.pp b');
    file.textContent=(pp[0]?pp[0].textContent:'')+' vs '+(pp[1]?pp[1].textContent:'');
    if(brand)brand.parentNode.insertBefore(file,brand.nextSibling);
    left.appendChild(head()); body.appendChild(pmv); left.appendChild(body);
    canvas.appendChild(gh); canvas.appendChild(gm); canvas.appendChild(ctl);
    right.appendChild(tabs); right.appendChild(psum);
    if(pmis)right.appendChild(pmis); if(ptl)right.appendChild(ptl);
    groups();
  }else{
    vg.appendChild(canvas); vg.appendChild(right);
    var pop=el('div','fgPop'); pop.appendChild(head(pop)); var pb=el('div','fgLb',pop); pb.appendChild(pmv);
    canvas.appendChild(gm); canvas.appendChild(ctl);
    if(narrow) vg.appendChild(pop); else canvas.appendChild(pop);
    right.appendChild(tabs); right.appendChild(psum);
    if(pmis)right.appendChild(pmis); if(ptl)right.appendChild(ptl);
    var nv=el('div','fgNav');
    if(hdin&&brand)hdin.insertBefore(nv,brand.nextSibling); else canvas.insertBefore(nv,canvas.firstChild);
    if(nav)nv.appendChild(nav);
    var mb=el('button','fgmb',nv); mb.id='fgmb'; mb.setAttribute('aria-label','Moves');
    mb.innerHTML='<svg class="i"><use href="#i-list-checks"/></svg>';
    mb.addEventListener('click',function(){pop.hidden=!pop.hidden});
    // At the minimum width the header has one row and no room left for the player plates and
    // the result, so the game header stays in the game column above the board instead of being
    // squeezed to nothing inside the header.
    if(narrow||!hdin) canvas.insertBefore(gh,canvas.firstChild); else hdin.insertBefore(gh,nv.nextSibling);
    groups();
  }

  /* the app sizes the board from a 404px panel that no longer exists to its right: report the
     canvas width instead, so the board gets the room it actually has. Only this one element is
     overridden; patching Element.prototype for the whole page was a debugging leftover. */
  var gmEl=document.querySelector('#v-game .gm');
  if(gmEl&&!gmEl.dataset.wide){gmEl.dataset.wide='1';var orig=gmEl.getBoundingClientRect;
    gmEl.getBoundingClientRect=function(){var r=orig.call(this);return new DOMRect(r.x,r.y,r.width+432,r.height)}}
  // his own mark, the one he uploaded: the detailed knight, not the flat one
  // srcset picks its candidate at load, so a window dragged from a 1x to a 2x display keeps
  // the 1x file and upscales it. Re-assign the srcset when the resolution changes.
  try{
    var repick=function(){['.appbrand img','.brand img','#v-home .hero img'].forEach(function(q){var im=document.querySelector(q);if(!im)return;var ss=im.getAttribute('srcset');if(!ss)return;im.removeAttribute('srcset');im.setAttribute('srcset',ss)})};
    [1,2,3].forEach(function(d){var mq=window.matchMedia('(resolution: '+d+'dppx)');if(mq.addEventListener)mq.addEventListener('change',repick);else if(mq.addListener)mq.addListener(repick)});
  }catch(e){}
  var LOGO='data:image/png;base64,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';
  // one line at the top of each screen saying what it is
  var HEADS={             };
  Object.keys(HEADS).forEach(function(k){
    var sec=document.querySelector('#v-'+k); if(!sec)return;
    var old=sec.querySelector('.fgHead'); if(old)old.remove();
    var h=HEADS[k], d=el('div','fgHead',null);
    var t=el('span','t',d); t.setAttribute('data-en',h[0]); t.setAttribute('data-ar',h[1]);
    var s2=el('span','s',d); s2.setAttribute('data-sen',h[2]); s2.setAttribute('data-sar',h[3]);
    if(h[4]==='n'){var c=el('span','c',d); var n=(typeof DB!=='undefined'&&DB.games)?DB.games.length:0;
      c.setAttribute('data-cen',n+' game'+(n===1?'':'s')); c.setAttribute('data-car',CNTn(n,'لعبة واحدة','لعبتين','# ألعاب','# لعبة'));}
    sec.insertBefore(d,sec.firstChild);
  });
  function decoRecent(){
    var cards=document.querySelectorAll('#recent .rc');
    for(var i=0;i<cards.length;i++){
      var c=cards[i], m=c.querySelector('.m'); if(!m||m.dataset.done)continue;
      var parts=(m.textContent||'').split(' \u00b7 ');
      var isRes=function(t){return /^(\d+[-\u2013]\d+|1\/2)/.test((t||'').trim())};
      var date=parts[0]||'', res=parts[1]||'', open=parts.slice(2).join(' \u00b7 ');
      if(parts.length===2&&isRes(parts[0])){date='';res=parts[0];open=parts[1]||'';}
      m.textContent=open; m.dataset.done='1';
      var box=document.createElement('span'); box.className='m2';
      var d=document.createElement('span'); d.className='d'; d.textContent=date;
      var r=document.createElement('span'); r.className='r'; r.textContent=res;
      box.appendChild(d); box.appendChild(r); c.appendChild(box);
    }
  }
  if(!CLUI.recentPatched){CLUI.recentPatched=1;var _rr=window.renderRecent;if(_rr)window.renderRecent=function(){_rr.apply(this,arguments);try{decoRecent()}catch(e){}};}
  setTimeout(decoRecent,60);
  function tidy(){try{
    document.querySelectorAll('#v-home *,#v-lib *,#v-stats *,#v-set *,#v-game #p-sum *').forEach(function(e){
      if(e.children.length===0&&e.textContent.trim()){var cs=getComputedStyle(e);if(cs.textTransform==='uppercase'){e.style.textTransform='none';e.style.letterSpacing='0'}}
    });
    var r=document.querySelector('#recent');if(r)r.style.gridTemplateColumns='repeat(3,minmax(0,1fr))';
    if(CLUI.fit)CLUI.fit();
  }catch(e){}}
  setTimeout(tidy,80);
  var sz=el('span','fgsz',canvas);
  CLUI.status=function(){try{var b=document.querySelector('#bd1').getBoundingClientRect();var ar=document.documentElement.lang==='ar';
    var extra='';
    try{if(typeof P!=='undefined'&&P&&P.moves){var n=P.moves.length,c=(typeof cur!=='undefined')?cur:0;
      extra=ar?(c===0?'\u0627\u0644\u0628\u062f\u0627\u064a\u0629 \u00b7 \u062f\u0648\u0631 \u0627\u0644\u0623\u0628\u064a\u0636':(' \u00b7 \u0627\u0644\u0646\u0642\u0644\u0629 '+c+' \u0645\u0646 '+n+' \u00b7 '+(c>=n?'\u0627\u0646\u062a\u0647\u062a':'\u062f\u0648\u0631 '+(c%2?'\u0627\u0644\u0623\u0633\u0648\u062f':'\u0627\u0644\u0623\u0628\u064a\u0636'))))
            :(c===0?'start \u00b7 white to move':(' \u00b7 move '+c+' of '+n+' \u00b7 '+(c>=n?'final position':(c%2?'black to move':'white to move'))));}}catch(e){}
    sz.textContent=extra.replace(/^ \u00b7 /,'')}catch(e){}};
  setTimeout(CLUI.status,200);
  if(CLUI.fitBoard)try{CLUI.fitBoard()}catch(e){}
  return V;
};

