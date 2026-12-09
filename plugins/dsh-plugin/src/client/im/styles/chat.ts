/**
 * Conversation screen stylesheet: header, pinned bar, message log, bubbles and
 * every message content variant.
 *
 * All selectors are scoped under `.dshc-im-app` / `.dshc-im-*`, colours resolve
 * through host `--dsw-*` tokens, and the chat wallpaper/corner presets respond
 * to the `data-wallpaper` / `data-corners` attributes the shell sets. Content
 * colours (avatar colour, media gradient) are the only inline values and are
 * applied in TSX from payload data.
 * @module
 */

export const CHAT_CSS = `
/* -- Conversation frame --------------------------------------------------- */
.dshc-im-chat{position:relative;min-height:0}

/* -- Conversation header -------------------------------------------------- */
.dshc-im-chat__header{min-height:56px;padding:5px 4px;gap:2px}
.dshc-im-chat__header .dshc-im-header__identity{padding:3px 4px;gap:8px;border-radius:10px}
.dshc-im-chat__header .dshc-im-header__title{display:flex;align-items:center;min-width:0}
.dshc-im-chat__title{display:flex;align-items:center;gap:5px;min-width:0;max-width:100%}
.dshc-im-chat__title-text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dshc-im-chat__header .dshc-im-avatar--sm{width:34px;height:34px}

/* -- Body, scroll area and wallpaper -------------------------------------- */
.dshc-im-chat__body{position:relative;display:flex;flex:1;min-height:0;flex-direction:column}
.dshc-im-chat__scroll{
  position:relative;display:flex;flex:1;min-height:0;flex-direction:column;
  overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;overflow-anchor:none;scrollbar-width:thin;
  padding:6px 10px 14px;background-color:var(--dsw-alias-bg-base);
}
.dshc-im-app[data-wallpaper="dots"] .dshc-im-chat__scroll{
  background-image:radial-gradient(var(--dsw-alias-border-l3) 1px, transparent 1px);
  background-size:16px 16px;
}
.dshc-im-app[data-wallpaper="grid"] .dshc-im-chat__scroll{
  background-image:
    repeating-linear-gradient(0deg, var(--dsw-alias-border-l3) 0 1px, transparent 1px 24px),
    repeating-linear-gradient(90deg, var(--dsw-alias-border-l3) 0 1px, transparent 1px 24px);
}
.dshc-im-chat__history-controls{flex:none}
.dshc-im-chat__history-controls:has([role="alert"]){position:sticky;top:0;z-index:1;background:var(--dsw-alias-bg-base)}
.dshc-im-chat__log{position:relative;flex:none;margin-top:auto}
.dshc-im-chat__window{position:absolute;left:0;right:0;display:flex;flex-direction:column;gap:2px}

/* -- Day / unread / service rows ------------------------------------------ */
.dshc-im-chat__day{
  align-self:center;margin:10px auto 4px;padding:2px 10px;border-radius:10px;
  background:var(--dshc-surface);color:var(--dsw-alias-label-tertiary);
  font-size:11px;font-weight:600;letter-spacing:.01em;
}
.dshc-im-chat__unread{
  display:flex;align-items:center;gap:8px;margin:6px 2px;
  color:var(--dshc-im-accent);font-size:11px;font-weight:600;
}
.dshc-im-chat__unread::before,.dshc-im-chat__unread::after{
  content:"";flex:1;height:1px;background:var(--dshc-accent-fill);opacity:.45;
}
.dshc-im-chat__service{
  align-self:center;max-width:88%;margin:4px auto;padding:3px 10px;border-radius:10px;
  background:var(--dshc-surface);color:var(--dsw-alias-label-tertiary);
  font-size:12px;text-align:center;
}

/* -- Message row ---------------------------------------------------------- */
.dshc-im-msg{
  position:relative;display:flex;align-items:flex-end;gap:7px;padding:1px 0;
  border-radius:12px;
}
.dshc-im-msg--own{justify-content:flex-end}
.dshc-im-msg--selecting{cursor:pointer}
.dshc-im-msg--continuation{padding-top:0}
.dshc-im-msg--selecting:hover,.dshc-im-msg--selected{background:var(--dsw-alias-interactive-bg-hover)}
.dshc-im-msg--highlight{animation:dshc-im-chat-flash 1.8s ease-out}
@keyframes dshc-im-chat-flash{
  0%,45%{background:var(--dsw-alias-interactive-bg-active)}
  100%{background:transparent}
}
.dshc-im-msg__check{
  display:inline-flex;flex:none;align-items:center;justify-content:center;align-self:center;
  width:20px;height:20px;margin-left:2px;border-radius:50%;
  border:1.5px solid var(--dsw-alias-border-l3);color:transparent;
}
.dshc-im-msg--own .dshc-im-msg__check{order:2;margin-left:6px;margin-right:2px}
.dshc-im-msg--selected .dshc-im-msg__check{
  background:var(--dshc-accent-fill);border-color:transparent;color:var(--dshc-accent-fg);
}
.dshc-im-msg__pic{display:flex;flex:none;align-items:flex-end;align-self:flex-end;width:32px}
.dshc-im-msg__main{
  display:flex;flex-direction:column;align-items:flex-start;gap:2px;
  min-width:0;max-width:min(78%,560px);
}
.dshc-im-msg--own .dshc-im-msg__main{align-items:flex-end;margin-left:auto}
.dshc-im-msg--channel .dshc-im-msg__main{max-width:min(92%,620px)}
.dshc-im-msg__author{
  max-width:100%;margin:0 4px 1px;overflow:hidden;font-size:12px;font-weight:600;
  text-overflow:ellipsis;white-space:nowrap;color:var(--dshc-im-accent);
}

/* -- Bubble --------------------------------------------------------------- */
.dshc-im-msg__bubble{
  position:relative;display:flex;flex-direction:column;gap:4px;min-width:0;max-width:100%;
  padding:6px 10px 7px;border-radius:15px;background:var(--dshc-im-bubble);
  color:var(--dsw-alias-label-primary);overflow-wrap:anywhere;
}
.dshc-im-msg--own .dshc-im-msg__bubble{
  background:var(--dshc-im-own-bubble);color:var(--dshc-im-own-bubble-fg);
}
.dshc-im-msg__bubble::after{
  content:"";position:absolute;bottom:0;width:9px;height:12px;
  background:inherit;pointer-events:none;
}
.dshc-im-msg--other .dshc-im-msg__bubble{border-bottom-left-radius:5px}
.dshc-im-msg--other .dshc-im-msg__bubble::after{left:-5px;clip-path:polygon(100% 0,100% 100%,0 100%)}
.dshc-im-msg--own .dshc-im-msg__bubble{border-bottom-right-radius:5px}
.dshc-im-msg--own .dshc-im-msg__bubble::after{right:-5px;clip-path:polygon(0 0,100% 100%,0 100%)}
.dshc-im-msg--channel .dshc-im-msg__bubble{border-radius:15px}
.dshc-im-msg--channel .dshc-im-msg__bubble::after{display:none}
.dshc-im-app[data-corners="round"] .dshc-im-msg__bubble{border-radius:22px}
.dshc-im-app[data-corners="round"] .dshc-im-msg--other .dshc-im-msg__bubble{border-bottom-left-radius:8px}
.dshc-im-app[data-corners="round"] .dshc-im-msg--own .dshc-im-msg__bubble{border-bottom-right-radius:8px}
.dshc-im-app[data-corners="round"] .dshc-im-msg--channel .dshc-im-msg__bubble{border-radius:22px}
.dshc-im-app[data-corners="square"] .dshc-im-msg__bubble{border-radius:4px}
.dshc-im-app[data-corners="square"] .dshc-im-msg--channel .dshc-im-msg__bubble{border-radius:4px}

/* -- Text tokens ---------------------------------------------------------- */
.dshc-im-msg__text,.dshc-im-msg__caption{
  font-size:calc(14px * var(--dshc-im-text-scale,1));line-height:1.4;
  white-space:pre-wrap;overflow-wrap:anywhere;text-align:left;
}
.dshc-im-msg__caption{margin:2px 0 0}
.dshc-im-msg__bold{font-weight:700}
.dshc-im-msg__italic{font-style:italic}
.dshc-im-msg__code{
  padding:1px 4px;border-radius:4px;background:var(--dshc-raised);
  color:inherit;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.92em;
  overflow-wrap:anywhere;
}
.dshc-im-msg--own .dshc-im-msg__code{
  background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);
}
.dshc-im-msg__spoiler{
  padding:0 3px;border:0;border-radius:4px;background:var(--dsw-alias-interactive-bg-active);
  color:inherit;font:inherit;cursor:pointer;filter:blur(4px);
}
.dshc-im-msg--own .dshc-im-msg__spoiler{
  background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);
}
.dshc-im-msg__spoiler[data-revealed="true"]{filter:none}
.dshc-im-msg__link{
  color:var(--dshc-im-accent);text-decoration:underline;text-underline-offset:2px;
  overflow-wrap:anywhere;
}
.dshc-im-msg--own .dshc-im-msg__link{color:inherit;text-decoration:underline}
.dshc-im-msg__mention{color:var(--dshc-im-accent);font-weight:600}
.dshc-im-msg--own .dshc-im-msg__mention{color:inherit;text-decoration:underline}

/* -- Meta row ------------------------------------------------------------- */
.dshc-im-msg__meta{
  display:flex;flex:none;align-self:flex-end;align-items:center;gap:3px;margin-top:-1px;
  color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:1;white-space:nowrap;
}
.dshc-im-msg--own .dshc-im-msg__meta{color:inherit;opacity:.78}
.dshc-im-msg__views{display:inline-flex;align-items:center;gap:2px;font-variant-numeric:tabular-nums}
.dshc-im-msg__edited{font-style:italic}
.dshc-im-msg__time{font-variant-numeric:tabular-nums}
.dshc-im-msg__delivery{display:inline-flex;align-items:center;color:inherit;opacity:.6}
.dshc-im-msg__delivery--read{opacity:1}

/* -- Reply quote / forwarded line ----------------------------------------- */
.dshc-im-msg__reply{
  display:flex;flex-direction:column;gap:1px;width:100%;min-width:0;
  padding:3px 7px;border:0;border-left:2px solid var(--dshc-im-accent);border-radius:6px;
  background:var(--dsw-alias-interactive-bg-hover);color:inherit;font:inherit;
  text-align:left;cursor:pointer;
}
.dshc-im-msg--own .dshc-im-msg__reply{
  background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);
  border-left-color:var(--dsw-alias-label-primary);
}
.dshc-im-msg__reply-author{font-size:11px;font-weight:700;color:var(--dshc-im-accent)}
.dshc-im-msg__reply-text{
  display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;
  color:var(--dsw-alias-label-secondary);font-size:calc(12px * var(--dshc-im-text-scale,1));
  overflow-wrap:anywhere;
}
.dshc-im-msg__forward{
  display:inline-flex;align-items:center;gap:4px;font-size:12px;font-weight:600;
  color:var(--dshc-im-accent);
}
.dshc-im-msg--own .dshc-im-msg__forward{color:inherit;opacity:.92}

/* -- Reactions ------------------------------------------------------------ */
.dshc-im-msg__reactions{display:flex;flex-wrap:wrap;gap:4px;margin-top:2px}
.dshc-im-reaction{
  display:inline-flex;align-items:center;gap:4px;min-height:24px;padding:2px 8px;
  border:1px solid var(--dsw-alias-border-l3);border-radius:12px;
  background:var(--dshc-surface);color:var(--dsw-alias-label-secondary);
  font:inherit;font-size:12px;line-height:1;cursor:pointer;
}
.dshc-im-reaction:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshc-im-reaction--mine{
  border-color:var(--dshc-im-accent);background:var(--dsw-alias-interactive-bg-active);
  color:var(--dshc-im-accent);
}
.dshc-im-reaction__count{font-weight:600;font-variant-numeric:tabular-nums}

/* -- Photo album / video -------------------------------------------------- */
.dshc-im-msg__album{display:flex;flex-direction:column;gap:3px;width:100%}
.dshc-im-media-grid{
  display:grid;gap:2px;width:100%;max-width:320px;overflow:hidden;border-radius:10px;
}
.dshc-im-media-grid--1{grid-template-columns:1fr}
.dshc-im-media-grid--2{grid-template-columns:1fr 1fr}
.dshc-im-media-grid--3{grid-template-columns:1.35fr 1fr;grid-template-rows:1fr 1fr}
.dshc-im-media-grid--3 .dshc-im-media:first-child{grid-row:span 2}
.dshc-im-media-grid--4{grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr}
.dshc-im-media{
  position:relative;display:flex;align-items:center;justify-content:center;
  min-height:62px;aspect-ratio:1;margin:0;padding:0;border:0;cursor:pointer;
  color:var(--dshc-accent-fg);font-size:26px;line-height:1;
}
.dshc-im-media-grid--1 .dshc-im-media{aspect-ratio:4/3;max-height:260px}
.dshc-im-media:hover{filter:brightness(1.05)}
.dshc-im-media__emoji{font-size:30px;opacity:.92}
.dshc-im-video{
  position:relative;display:flex;align-items:center;justify-content:center;width:100%;
  max-width:320px;aspect-ratio:16/10;margin:0;padding:0;border:0;border-radius:10px;
  overflow:hidden;cursor:pointer;color:var(--dshc-accent-fg);
}
.dshc-im-video__emoji{
  position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);font-size:40px;opacity:.5;
}
.dshc-im-video__play{
  position:relative;display:inline-flex;align-items:center;justify-content:center;
  width:46px;height:46px;border-radius:50%;
  background:var(--dshc-accent-fg);color:var(--dsw-alias-label-primary);
}
.dshc-im-video__duration{
  position:absolute;right:7px;bottom:7px;padding:1px 6px;border-radius:8px;
  background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base);
  font-size:11px;font-variant-numeric:tabular-nums;
}

/* -- Voice / audio -------------------------------------------------------- */
.dshc-im-voice{display:flex;align-items:center;gap:9px;min-width:min(190px,100%);max-width:300px}
.dshc-im-voice__play,.dshc-im-audio__play{
  display:inline-flex;flex:none;align-items:center;justify-content:center;
  width:36px;height:36px;padding:0;border:0;border-radius:50%;
  background:var(--dsw-alias-interactive-bg-active);color:var(--dshc-im-accent);cursor:pointer;
}
.dshc-im-msg--own .dshc-im-voice__play,.dshc-im-msg--own .dshc-im-audio__play{
  background:var(--dsw-alias-bg-base);color:var(--dshc-im-accent);
}
.dshc-im-voice__wave{
  display:flex;flex:1;align-items:center;gap:2px;min-width:0;height:22px;overflow:hidden;
}
.dshc-im-voice__bar{flex:none;width:2px;border-radius:1px;background:var(--dsw-alias-label-tertiary)}
.dshc-im-voice__bar--played{background:var(--dshc-im-accent)}
.dshc-im-msg--own .dshc-im-voice__bar{background:var(--dshc-accent-fg);opacity:.45}
.dshc-im-msg--own .dshc-im-voice__bar--played{opacity:1}
.dshc-im-voice__time{
  flex:none;color:var(--dsw-alias-label-tertiary);font-size:11px;font-variant-numeric:tabular-nums;
}
.dshc-im-msg--own .dshc-im-voice__time{color:inherit;opacity:.8}
.dshc-im-audio{display:flex;align-items:center;gap:9px;min-width:min(200px,100%);max-width:300px}
.dshc-im-audio__body{display:flex;flex:1;min-width:0;flex-direction:column;gap:1px}
.dshc-im-audio__title{
  overflow:hidden;font-size:calc(13px * var(--dshc-im-text-scale,1));font-weight:600;
  text-overflow:ellipsis;white-space:nowrap;
}
.dshc-im-audio__performer{
  overflow:hidden;color:var(--dsw-alias-label-tertiary);font-size:11px;
  text-overflow:ellipsis;white-space:nowrap;
}
.dshc-im-audio__track{
  display:block;height:3px;margin-top:3px;border-radius:2px;overflow:hidden;
  background:var(--dsw-alias-border-l3);
}
.dshc-im-audio__fill{display:block;height:100%;border-radius:2px;background:var(--dshc-im-accent)}
.dshc-im-audio__time{
  flex:none;color:var(--dsw-alias-label-tertiary);font-size:11px;font-variant-numeric:tabular-nums;
}
.dshc-im-msg--own .dshc-im-audio__performer,.dshc-im-msg--own .dshc-im-audio__time{
  color:inherit;opacity:.78;
}
.dshc-im-msg--own .dshc-im-audio__track{background:var(--dshc-accent-fg);opacity:.55}
.dshc-im-msg--own .dshc-im-audio__fill{background:var(--dshc-accent-fg)}

/* -- File ----------------------------------------------------------------- */
.dshc-im-file{
  display:flex;align-items:center;gap:9px;min-width:min(190px,100%);max-width:300px;
  color:inherit;text-decoration:none;
}
a.dshc-im-file:hover .dshc-im-file__name{text-decoration:underline}
.dshc-im-file__tile{
  display:inline-flex;flex:none;align-items:center;justify-content:center;
  width:38px;height:38px;border-radius:10px;
  background:var(--dshc-raised);color:var(--dshc-im-accent);
}
.dshc-im-msg--own .dshc-im-file__tile{background:var(--dsw-alias-bg-base)}
.dshc-im-file__body{display:flex;flex:1;min-width:0;flex-direction:column;gap:1px}
.dshc-im-file__name{
  font-size:calc(13px * var(--dshc-im-text-scale,1));font-weight:600;overflow-wrap:anywhere;
}
.dshc-im-file__meta{color:var(--dsw-alias-label-tertiary);font-size:11px}
.dshc-im-msg--own .dshc-im-file__meta{color:inherit;opacity:.78}
.dshc-im-file__download{display:inline-flex;flex:none;opacity:.7}

/* -- Sticker / GIF -------------------------------------------------------- */
.dshc-im-sticker{display:flex;flex-direction:column;align-items:center;gap:1px;padding:2px 4px}
.dshc-im-sticker__glyph{padding:2px;font-size:62px;line-height:1}
.dshc-im-sticker__label{color:var(--dsw-alias-label-tertiary);font-size:11px}
.dshc-im-msg--own .dshc-im-sticker__label{color:inherit;opacity:.78}
.dshc-im-gif{
  position:relative;display:flex;align-items:center;justify-content:center;
  width:220px;max-width:100%;height:150px;border-radius:10px;overflow:hidden;
}
.dshc-im-gif__glyph{font-size:46px;line-height:1}
.dshc-im-gif__label{
  position:absolute;left:7px;bottom:7px;padding:1px 6px;border-radius:8px;
  background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base);
  font-size:10px;font-weight:700;letter-spacing:.04em;
}

/* -- Poll ----------------------------------------------------------------- */
.dshc-im-poll{display:flex;flex-direction:column;gap:6px;min-width:min(220px,100%);max-width:320px}
.dshc-im-poll__question{
  font-size:calc(14px * var(--dshc-im-text-scale,1));font-weight:600;line-height:1.35;
}
.dshc-im-poll__badges{display:flex;flex-wrap:wrap;gap:4px}
.dshc-im-poll__badge{
  padding:1px 7px;border-radius:8px;background:var(--dshc-raised);
  color:var(--dsw-alias-label-secondary);font-size:10px;font-weight:600;
}
.dshc-im-msg--own .dshc-im-poll__badge{
  background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);
}
.dshc-im-poll__option{
  position:relative;display:flex;align-items:center;gap:7px;width:100%;min-height:34px;
  padding:7px 10px;border:1px solid var(--dsw-alias-border-l3);border-radius:9px;
  background:transparent;color:inherit;font:inherit;
  font-size:calc(13px * var(--dshc-im-text-scale,1));text-align:left;cursor:pointer;overflow:hidden;
}
.dshc-im-poll__option:disabled{cursor:default}
.dshc-im-poll__option--mine{border-color:var(--dshc-im-accent)}
.dshc-im-poll__option--correct{border-color:var(--dshc-im-success)}
.dshc-im-poll__bar{
  position:absolute;left:0;top:0;bottom:0;background:var(--dshc-raised);pointer-events:none;
}
.dshc-im-msg--own .dshc-im-poll__bar{background:var(--dsw-alias-bg-base);opacity:.3}
.dshc-im-poll__label{position:relative;z-index:1;flex:1;min-width:0;overflow-wrap:anywhere}
.dshc-im-poll__pct{
  position:relative;z-index:1;flex:none;font-size:11px;font-weight:600;opacity:.75;
  font-variant-numeric:tabular-nums;
}
.dshc-im-poll__mark{position:relative;z-index:1;display:inline-flex;flex:none;color:var(--dshc-im-accent)}
.dshc-im-poll__mark--correct{color:var(--dshc-im-success)}
.dshc-im-msg--own .dshc-im-poll__mark{color:inherit}
.dshc-im-poll__meta{
  display:flex;flex-wrap:wrap;gap:8px;color:var(--dsw-alias-label-tertiary);font-size:11px;
}
.dshc-im-msg--own .dshc-im-poll__meta{color:inherit;opacity:.78}

/* -- Link card ------------------------------------------------------------ */
.dshc-im-linkcard{
  display:flex;flex-direction:column;gap:1px;min-width:min(200px,100%);max-width:320px;
  padding:7px 9px;border-left:2px solid var(--dshc-im-accent);border-radius:6px;
  background:var(--dshc-raised);color:inherit;text-decoration:none;overflow-wrap:anywhere;
}
.dshc-im-linkcard:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshc-im-linkcard__site{
  display:inline-flex;align-items:center;gap:4px;color:var(--dshc-im-accent);
  font-size:11px;font-weight:600;
}
.dshc-im-linkcard__title{font-size:calc(13px * var(--dshc-im-text-scale,1));font-weight:600}
.dshc-im-linkcard__desc{
  display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;
  color:var(--dsw-alias-label-secondary);font-size:12px;
}
.dshc-im-linkcard__url{
  overflow:hidden;color:var(--dsw-alias-label-tertiary);font-size:11px;
  text-overflow:ellipsis;white-space:nowrap;
}
.dshc-im-msg--own .dshc-im-linkcard{
  background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);
  border-left-color:var(--dsw-alias-label-primary);
}
.dshc-im-msg--own .dshc-im-linkcard__site{color:var(--dshc-im-accent)}

/* -- Location ------------------------------------------------------------- */
.dshc-im-location{
  position:relative;display:flex;flex-direction:column;justify-content:flex-end;
  width:240px;max-width:100%;height:150px;padding:0;border:0;border-radius:10px;
  overflow:hidden;cursor:pointer;text-align:left;
}
.dshc-im-location__pin{
  position:absolute;left:50%;top:44%;transform:translate(-50%,-50%);
  display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;
  border-radius:50%;background:var(--dshc-accent-fg);
  color:var(--dsw-alias-label-primary);
}
.dshc-im-location__info{
  display:flex;flex-direction:column;gap:1px;padding:6px 9px;
  background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base);
}
.dshc-im-location__title{font-size:12px;font-weight:600}
.dshc-im-location__address{font-size:11px;opacity:.8}

/* -- Contact card --------------------------------------------------------- */
.dshc-im-contact{
  display:flex;align-items:center;gap:9px;min-width:min(210px,100%);max-width:300px;padding:0;
  border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;
}
.dshc-im-contact__body{display:flex;flex:1;min-width:0;flex-direction:column;gap:1px}
.dshc-im-contact__name{
  overflow:hidden;font-size:calc(13px * var(--dshc-im-text-scale,1));font-weight:600;
  text-overflow:ellipsis;white-space:nowrap;
}
.dshc-im-contact__meta{color:var(--dsw-alias-label-tertiary);font-size:11px}
.dshc-im-msg--own .dshc-im-contact__meta{color:inherit;opacity:.78}
.dshc-im-contact__chevron{display:inline-flex;flex:none;opacity:.6}

/* -- Pinned message bar --------------------------------------------------- */
.dshc-im-chat__pinned{
  display:flex;flex:none;align-items:center;gap:2px;min-height:40px;
  padding:3px 6px 3px 10px;border-bottom:1px solid var(--dsw-alias-border-l3);
  background:var(--dsw-alias-bg-base);
}
.dshc-im-chat__pinned-main{
  display:flex;flex:1;min-width:0;align-items:center;gap:8px;padding:2px 4px;
  border:0;border-radius:10px;background:transparent;color:inherit;font:inherit;
  text-align:left;cursor:pointer;
}
.dshc-im-chat__pinned-main:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshc-im-chat__pinned-icon{display:inline-flex;flex:none;color:var(--dshc-im-accent)}
.dshc-im-chat__pinned-text{display:flex;flex:1;min-width:0;flex-direction:column}
.dshc-im-chat__pinned-title{color:var(--dshc-im-accent);font-size:11px;font-weight:600}
.dshc-im-chat__pinned-excerpt{
  overflow:hidden;color:var(--dsw-alias-label-secondary);font-size:12px;
  text-overflow:ellipsis;white-space:nowrap;
}

/* -- Jump to latest ------------------------------------------------------- */
.dshc-im-chat__jump{
  position:absolute;right:12px;bottom:12px;z-index:4;
  display:inline-flex;align-items:center;gap:5px;padding:6px 12px;
  border:1px solid var(--dsw-alias-border-l3);border-radius:16px;
  background:var(--dshc-surface);color:var(--dshc-im-accent);
  font:inherit;font-size:12px;font-weight:600;cursor:pointer;
}
.dshc-im-chat__jump:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshc-im-chat__jump-badge{
  display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:18px;
  padding:0 5px;border-radius:9px;background:var(--dshc-accent-fill);
  color:var(--dshc-accent-fg);font-size:10px;font-weight:700;
}

/* -- Selection header ----------------------------------------------------- */
.dshc-im-chat__selbar{
  display:flex;flex:none;align-items:center;gap:4px;min-height:54px;padding:5px 6px;
  background:var(--dsw-alias-bg-base);border-bottom:1px solid var(--dsw-alias-border-l3);
}
.dshc-im-chat__selcount{
  flex:1;min-width:0;padding:0 4px;overflow:hidden;font-size:15px;font-weight:600;
  text-overflow:ellipsis;white-space:nowrap;
}
.dshc-im-chat__selactions{display:flex;flex:none;align-items:center;gap:2px}
.dshc-im-message-file{display:grid;gap:4px;min-width:0;overflow-wrap:anywhere}
.dshc-im-message-file img,.dshc-im-message-file video,.dshc-im-message-file audio{max-width:100%}
.dshc-im-message-file img,.dshc-im-message-file video{max-height:240px;object-fit:contain;border-radius:10px}
`;
