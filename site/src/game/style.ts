// The game's own controls. A constructed stylesheet, so no bundler has to know about it.
export const CSS = `
.cxg-field { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.cxg-field:focus { outline: none; }
.cxg-field:focus-visible { outline: 2px solid var(--action, #4f8ef7); outline-offset: -4px; }
.cxg-hud { position: absolute; z-index: 2; left: 50%; bottom: 44px; translate: -50% 0; display: flex; flex-direction: column; align-items: center; gap: 8px; width: max-content; max-width: calc(100% - 16px); font-family: var(--font-body, 'Onest', system-ui, sans-serif); color: var(--ink, #e6edf3); }
.cxg-legend { display: flex; flex-wrap: wrap; justify-content: center; gap: 4px 14px; margin: 0; padding: 4px 12px; border-radius: 999px; background: color-mix(in srgb, var(--paper, #0f1115) 82%, transparent); font-size: 13px; list-style: none; color: var(--ink-soft, #c3ccd6); }
.cxg-legend li { display: flex; align-items: center; gap: 6px; }
.cxg-legend b { display: grid; place-items: center; width: 18px; height: 18px; border-radius: 5px; color: var(--paper, #0f1115); }
.cxg-legend svg { width: 13px; height: 13px; }
.cxg-playing .cxg-legend { visibility: hidden; }
.cxg-bar { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 8px 16px; padding: 8px 8px 8px 16px; border: 1px solid var(--line-hi, #3a414c); border-radius: 16px; background: color-mix(in srgb, var(--panel, #161b22) 90%, transparent); box-shadow: 0 16px 40px #0009; }
.cxg-stats { display: flex; gap: 16px; margin: 0; }
.cxg-stats div { display: flex; flex-direction: column; min-width: 52px; }
.cxg-stats dt { font-size: 11px; color: var(--ink-2, #8b949e); }
.cxg-stats dd { margin: 0; font: 600 17px/1.2 var(--font-display, 'Tektur', system-ui, sans-serif); font-variant-numeric: tabular-nums; white-space: nowrap; }
.cxg-stats .cxg-clock { color: var(--time-ink, #c0a0fb); }
.cxg-buttons { display: flex; gap: 6px; }
.cxg-btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-width: 44px; height: 44px; padding: 0 16px; border: 1px solid var(--line-hi, #3a414c); border-radius: 10px; background: transparent; color: var(--ink, #e6edf3); font: 600 15px var(--font-body, 'Onest', system-ui, sans-serif); cursor: pointer; touch-action: manipulation; }
.cxg-btn svg { width: 18px; height: 18px; flex: none; }
.cxg-btn:hover { border-color: var(--action, #4f8ef7); }
.cxg-btn:focus-visible { outline: 2px solid var(--action, #4f8ef7); outline-offset: 2px; }
/* the game is violet: the page's filled blue is the download's alone */
.cxg-btn.cxg-main { background: color-mix(in srgb, var(--time, #9b5cf6) 22%, var(--panel, #161b22)); border-color: var(--time, #9b5cf6); min-width: 124px; }
.cxg-btn.cxg-main:hover { background: color-mix(in srgb, var(--time, #9b5cf6) 34%, var(--panel, #161b22)); border-color: var(--time-ink, #c0a0fb); }
.cxg-btn.cxg-main:active { background: color-mix(in srgb, var(--time, #9b5cf6) 46%, var(--panel, #161b22)); }
.cxg-btn.cxg-main:focus-visible { outline-color: var(--time-ink, #c0a0fb); }
.cxg-btn.cxg-icon { padding: 0; }
.cxg-card { position: absolute; z-index: 3; left: 50%; translate: -50% -50%; display: flex; flex-direction: column; align-items: center; gap: 6px; width: max-content; max-width: calc(100% - 24px); padding: 18px 28px; border: 1px solid var(--line-hi, #3a414c); border-radius: 16px; background: color-mix(in srgb, var(--panel, #161b22) 96%, transparent); box-shadow: 0 24px 70px #000c; text-align: center; font-family: var(--font-body, 'Onest', system-ui, sans-serif); color: var(--ink, #e6edf3); animation: cxg-in 320ms cubic-bezier(0.2, 0.7, 0.2, 1) both; }
.cxg-card p { margin: 0; color: inherit; }
.cxg-card .cxg-title { font: 600 20px var(--font-display, 'Tektur', system-ui, sans-serif); }
.cxg-card .cxg-record { color: var(--gold, #f5c518); font-weight: 600; }
.cxg-card .cxg-line { color: var(--ink-soft, #c3ccd6); font-size: 14px; }
.cxg-card .cxg-btn { margin-top: 8px; }
.cxg-toast { position: absolute; z-index: 4; left: 50%; translate: -50% 0; width: max-content; bottom: 112px; display: flex; align-items: center; gap: 12px; max-width: calc(100% - 32px); padding: 10px 16px 10px 10px; border: 1px solid var(--rare, #4f9dff); border-radius: 12px; background: var(--panel, #161b22); box-shadow: 0 16px 40px #000a, 0 0 28px color-mix(in srgb, var(--tone, #4f9dff) 35%, transparent); font-family: var(--font-body, 'Onest', system-ui, sans-serif); color: var(--ink, #e6edf3); pointer-events: none; animation: cxg-toast 3.2s cubic-bezier(0.2, 0.7, 0.2, 1) both; border-color: var(--tone, #4f9dff); }
.cxg-toast b { display: grid; place-items: center; width: 40px; height: 40px; clip-path: polygon(30% 0, 70% 0, 100% 30%, 100% 70%, 70% 100%, 30% 100%, 0 70%, 0 30%); background: var(--tone, #4f9dff); color: var(--paper, #0f1115); }
.cxg-toast b svg { width: 20px; height: 20px; }
.cxg-toast small { display: block; font-size: 11px; color: var(--tone, #4f9dff); }
.cxg-toast span { font: 600 15px var(--font-display, 'Tektur', system-ui, sans-serif); }
.cxg-pad { position: absolute; z-index: 2; left: 50%; width: 168px; height: 168px; translate: -50% 0; display: none; }
.cxg-pad button { position: absolute; width: 56px; height: 56px; display: grid; place-items: center; padding: 0; border: 1px solid color-mix(in srgb, var(--mark-b, #8162fe) 55%, transparent); border-radius: 14px; background: color-mix(in srgb, var(--paper, #0f1115) 62%, transparent); color: var(--mark-a, #2eb6fe); touch-action: none; user-select: none; -webkit-user-select: none; }
.cxg-pad button:active { background: color-mix(in srgb, var(--mark-b, #8162fe) 45%, transparent); color: var(--ink, #e6edf3); }
.cxg-pad svg { width: 30px; height: 30px; fill: currentColor; }
.cxg-pad svg .cxg-way { fill: none; stroke: var(--paper, #0f1115); stroke-width: 1.4; stroke-linecap: round; stroke-linejoin: round; }
.cxg-pad [data-k='game-up'] { left: 56px; top: 0; }
.cxg-pad [data-k='game-left'] { left: 0; top: 56px; }
.cxg-pad [data-k='game-right'] { right: 0; top: 56px; }
.cxg-pad [data-k='game-down'] { left: 56px; bottom: 0; }
.cxg-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
@media (max-width: 560px) {
  .cxg-hud { bottom: 36px; }
  .cxg-legend { font-size: 12px; gap: 2px 10px; border-radius: 12px; }
  .cxg-bar { gap: 6px 8px; padding: 6px 6px 6px 10px; }
  .cxg-stats { gap: 8px; }
  .cxg-stats div { min-width: 0; }
  .cxg-stats dd { font-size: 14px; }
  .cxg-btn { padding: 0 10px; font-size: 14px; }
  .cxg-btn.cxg-main { min-width: 108px; }
  .cxg-btn.cxg-icon { padding: 0; }
}
@media (max-height: 520px) { .cxg-legend { display: none; } .cxg-hud { bottom: 12px; } }
/* touch screens: the cross has its own place from the start, under the right thumb, and no days run there */
.cxg-touch .cxg-pad { left: auto; right: 8px; bottom: 36px; translate: none; width: 144px; height: 144px; }
.cxg-touch.cxg-playing .cxg-pad { display: block; }
.cxg-touch .cxg-pad button { width: 48px; height: 48px; }
.cxg-touch .cxg-pad [data-k='game-up'], .cxg-touch .cxg-pad [data-k='game-down'] { left: 48px; }
.cxg-touch .cxg-pad [data-k='game-left'], .cxg-touch .cxg-pad [data-k='game-right'] { top: 48px; }
.cxg-touch .cxg-hud { left: 8px; bottom: 36px; translate: none; width: calc(100% - 168px); max-width: 320px; }
.cxg-touch .cxg-legend { position: absolute; left: 0; bottom: calc(100% + 6px); justify-content: flex-start; width: max-content; max-width: calc(100vw - 16px); border-radius: 12px; }
.cxg-touch .cxg-bar { box-sizing: border-box; width: 100%; padding: 6px; }
.cxg-touch .cxg-stats { flex-wrap: wrap; justify-content: center; }
.cxg-touch .cxg-buttons { width: 100%; }
.cxg-touch .cxg-buttons .cxg-main { flex: 1; min-width: 0; }
.cxg-touch.cxg-side .cxg-pad { bottom: 12px; }
.cxg-touch.cxg-side .cxg-hud { left: auto; right: 8px; bottom: 164px; width: 160px; }
.cxg-touch.cxg-side .cxg-legend { width: 160px; }
/* a short screen whose heading reaches over the column: the figures in one line, without their names */
.cxg-touch.cxg-tight .cxg-pad { bottom: 4px; }
.cxg-touch.cxg-tight .cxg-hud { bottom: 149px; }
.cxg-touch.cxg-tight .cxg-bar { gap: 4px; }
.cxg-touch.cxg-tight .cxg-stats { flex-wrap: nowrap; gap: 8px; }
.cxg-touch.cxg-tight .cxg-stats dt, .cxg-touch.cxg-tight .cxg-stats div:last-child { display: none; }
.cxg-touch .cxg-toast { box-sizing: border-box; translate: none; }
/* upright, while playing: the rules take the strip under the cross, where no days run */
.cxg-touch:not(.cxg-side).cxg-playing .cxg-legend { visibility: visible; position: absolute; top: calc(100% + 2px); bottom: auto; left: 0; justify-content: center; align-content: center; width: calc(100vw - 16px); height: 32px; gap: 0 10px; padding: 0; background: none; line-height: 16px; }
.cxg-touch.cxg-side.cxg-playing .cxg-legend { visibility: visible; }
.cxg-touch:not(.cxg-playing):not(.cxg-side) .cxg-hud { bottom: 44px; }
/* a touch screen before the first game: only "Play", and the record once there is one; the field stays quiet */
.cxg-touch .cxg-field { transition: opacity 400ms; }
.cxg-touch::before { content: ''; position: absolute; z-index: 1; left: 0; right: 0; top: var(--cxg-head, 0px); height: 140px; background: linear-gradient(var(--paper, #0f1115), transparent); opacity: 0; transition: opacity 400ms; pointer-events: none; }
.cxg-touch.cxg-idle::before { opacity: 1; }
.cxg-touch.cxg-idle .cxg-field { opacity: 0.5; }
.cxg-touch.cxg-idle .cxg-legend, .cxg-touch.cxg-idle .cxg-icon, .cxg-touch.cxg-idle .cxg-stats div:not(:last-child), .cxg-touch.cxg-idle:not(.cxg-has-best) .cxg-stats { display: none; }
.cxg-touch.cxg-idle .cxg-hud { left: 50%; right: auto; bottom: 60px; translate: -50% 0; width: max-content; }
.cxg-touch.cxg-idle .cxg-bar { width: auto; padding: 0; border: 0; background: none; box-shadow: none; }
.cxg-touch.cxg-idle .cxg-stats { width: 100%; text-align: center; }
.cxg-touch.cxg-idle .cxg-stats div { flex: 1; }
.cxg-touch.cxg-idle .cxg-buttons { width: auto; }
.cxg-touch.cxg-idle .cxg-main { flex: none; min-width: 176px; height: 48px; }
@media (max-height: 520px) { .cxg-touch.cxg-idle .cxg-hud { bottom: 12px; } }
@keyframes cxg-in { from { opacity: 0; scale: 0.9; } }
@keyframes cxg-toast { 0% { opacity: 0; transform: translateY(24px); } 10%, 85% { opacity: 1; transform: none; } 100% { opacity: 0; transform: translateY(12px); } }
@media (prefers-reduced-motion: reduce) { .cxg-card { animation: none; } .cxg-toast { animation-name: cxg-fade; } .cxg-touch .cxg-field, .cxg-touch::before { transition: none; } }
@media (max-width: 340px) { .cxg-touch .cxg-buttons .cxg-main { white-space: nowrap; } .cxg-touch:not(.cxg-idle) .cxg-buttons .cxg-main svg { display: none; } }
@keyframes cxg-fade { 0%, 100% { opacity: 0; } 10%, 85% { opacity: 1; } }
`;
