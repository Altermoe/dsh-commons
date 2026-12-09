/**
 * Chats-tab stylesheet: search entry, folder capsules, the dense
 * conversation rows, community rows and the capability-channel block.
 *
 * Hand-authored structure on top of the shared IM primitives. Colours resolve
 * through host `--dsw-*` tokens (light/dark and accent stay owned by the host);
 * the only literal colours are content colours delivered inline by the
 * payload (avatar colours). All selectors carry the `dshc-im-`
 * namespace and are validated by `im-css.spec.ts`.
 * @module
 */

export const CHATS_CSS = `
/* -- Tab body ------------------------------------------------------------- */
.dshc-im-chats{
  display:flex;flex:1;min-height:0;flex-direction:column;
}
.dshc-im-chats--archived{padding-bottom:8px}
.dshc-im-chats>.dshc-im-empty{flex:1}
.dshc-im-chats__discovery{display:grid;flex:1 0 auto;place-items:center;padding:12px}

/* -- Search entry (a button that looks like the search field) ------------- */
.dshc-im-chats__search{
  flex:1;min-width:0;gap:8px;min-height:38px;
  padding:0 12px;border:0;border-radius:19px;
  background:var(--dshc-surface);color:var(--dshc-secondary);
  font:inherit;font-size:14px;text-align:left;cursor:pointer;
}
.dshc-im-chats__search:hover{background:var(--dshc-hover)}
.dshc-im-chats__search:active{background:var(--dshc-active)}
.dshc-im-chats__searchlabel{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

/* -- Folder capsules ------------------------------------------------------ */
.dshc-im-folderbar{
  display:flex;flex:none;align-items:center;gap:6px;min-width:0;
  padding:2px 12px 4px;
}
.dshc-im-folderbar .dshc-im-chips{flex:1;min-width:0}
.dshc-im-folderbar__edit{
  display:inline-flex;flex:none;align-items:center;justify-content:center;
  width:30px;height:30px;padding:0;border:0;border-radius:15px;
  background:var(--dshc-surface);color:var(--dsw-alias-label-secondary);cursor:pointer;
}
.dshc-im-folderbar__edit:hover{background:var(--dshc-hover)}
.dshc-im-folderbar__edit:active{background:var(--dshc-active)}

/* -- Conversation list ---------------------------------------------------- */
.dshc-im-chatlist{display:flex;flex:none;flex-direction:column}

/* One row: wrapper (hover + hairlines), main button, trailing action. */
.dshc-im-chatrow{
  position:relative;display:flex;flex:none;align-items:stretch;min-height:70px;
  color:var(--dsw-alias-label-primary);
  user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;
}
.dshc-im-chatrow::after{
  content:"";position:absolute;left:78px;right:14px;bottom:0;height:1px;
  background:var(--dshc-im-hairline);pointer-events:none;
}
.dshc-im-chatrow:last-child::after{display:none}
.dshc-im-chatrow:where(:not(.dshc-im-chatrow--offline)):hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshc-im-chatrow:where(:not(.dshc-im-chatrow--offline)):active{background:var(--dsw-alias-interactive-bg-active)}
.dshc-im-section-nav .dshc-im-chatrow:has(>.dshc-im-chatrow__main[aria-current=page]){
  background:var(--dsw-alias-interactive-bg-active);
}
.dshc-im-section-nav .dshc-im-chatrow__main[aria-current=page] .dshc-im-chatrow__title{
  color:var(--dshc-im-accent);font-weight:600;
}
.dshc-im-chatrow__main{
  display:flex;flex:1;min-width:0;align-items:center;gap:10px;
  padding:8px 4px 8px 14px;
  border:0;border-radius:0;background:transparent;color:inherit;font:inherit;
  text-align:left;cursor:pointer;
}
.dshc-im-chatrow__body{display:flex;flex:1;min-width:0;flex-direction:column;gap:3px}
.dshc-im-chatrow__top{display:flex;align-items:center;gap:6px;min-width:0}
.dshc-im-chatrow__title{
  display:flex;flex:1;min-width:0;align-items:center;gap:4px;
  font-size:15px;font-weight:500;line-height:1.2;
}
.dshc-im-chatrow__name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dshc-im-chatrow--unread .dshc-im-chatrow__title{font-weight:600}
.dshc-im-chatrow__mark{display:inline-flex;flex:none;align-items:center;color:var(--dsw-alias-label-tertiary)}
.dshc-im-chatrow__time{
  flex:none;font-size:11px;color:var(--dsw-alias-label-tertiary);
  font-variant-numeric:tabular-nums;
}
.dshc-im-chatrow--unread .dshc-im-chatrow__time{color:var(--dshc-im-accent)}
.dshc-im-chatrow__bottom{display:flex;align-items:center;gap:8px;min-width:0}
.dshc-im-chatrow__excerpt{
  display:flex;flex:1;min-width:0;align-items:center;gap:4px;
  font-size:13px;color:var(--dsw-alias-label-tertiary);
}
.dshc-im-chatrow--unread .dshc-im-chatrow__excerpt{color:var(--dsw-alias-label-secondary)}
.dshc-im-chatrow__text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dshc-im-chatrow__draft{
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dshc-im-danger);
}
.dshc-im-chatrow__check{display:inline-flex;flex:none;color:var(--dsw-alias-label-tertiary)}
.dshc-im-chatrow__check--read{color:var(--dshc-im-accent)}
.dshc-im-chatrow__more{
  display:inline-flex;flex:none;align-items:center;justify-content:center;align-self:center;
  width:30px;height:30px;margin-right:6px;padding:0;border:0;border-radius:50%;
  background:transparent;color:var(--dshc-secondary);cursor:pointer;
}
.dshc-im-chatrow__more:hover{background:var(--dshc-hover)}
.dshc-im-chatrow__more:active{background:var(--dshc-active)}
.dshc-im-chatrow__chev{
  display:inline-flex;flex:none;align-items:center;justify-content:center;align-self:center;
  width:34px;height:36px;margin-block:8px;margin-inline-end:8px;padding:0;border:0;border-radius:10px;
  background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer;
}
.dshc-im-chatrow__chev:hover{background:var(--dsw-alias-interactive-bg-active)}
.dshc-im-chatrow--community{min-height:0}
.dshc-im-chatrow--community::after{left:60px;right:8px}
.dshc-im-chatrow--community .dshc-im-chatrow__main{padding-inline-start:8px}
.dshc-im-chatrow--community .dshc-im-chatrow__title{font-weight:600}
.dshc-im-chatrow--offline .dshc-im-chatrow__main{cursor:default}

/* Nested community chats keep the rail but shrink the avatar and the gap. */
.dshc-im-chatrow--sub{min-height:56px}
.dshc-im-chatrow--sub .dshc-im-chatrow__main{padding-left:28px;gap:8px}
.dshc-im-chatrow--sub::after{left:68px}
.dshc-im-chatrow--sub .dshc-im-chatrow__title{font-size:14px}
.dshc-im-chatrow--sub .dshc-im-chatrow__excerpt{font-size:12px}
.dshc-im-chatrow--sub .dshc-im-chatrow__more{width:28px;height:28px}

.dshc-im-community-status{flex:0 1 auto;min-width:0;margin-inline-end:auto}
.dshc-im-community-status::before{
  content:"";flex:none;box-sizing:border-box;width:6px;height:6px;border-radius:50%;
  background:var(--dsw-alias-label-tertiary);
}
.dshc-im-community-status[data-state=online]{
  background:color-mix(in srgb,var(--dshc-im-success) 14%,var(--dshc-base));
}
.dshc-im-community-status[data-state=online]::before{background:var(--dshc-im-success)}
.dshc-im-community-status[data-state=unknown]::before{
  border:1px solid var(--dsw-alias-label-tertiary);background:transparent;
}

/* -- Capability channels -------------------------------------------------- */
.dshc-im-caps{display:flex;flex:none;flex-direction:column;padding-top:4px}
.dshc-im-caps__head{display:flex;align-items:center;gap:8px;padding:10px 14px 4px}
.dshc-im-caps__title{
  flex:1;min-width:0;font-size:11px;font-weight:600;letter-spacing:.03em;
  text-transform:uppercase;color:var(--dshc-im-accent);
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
}
.dshc-im-caps__count{
  flex:none;font-size:11px;color:var(--dsw-alias-label-tertiary);
  font-variant-numeric:tabular-nums;
}
.dshc-im-caps__skel{display:flex;flex-direction:column}
.dshc-im-caps__skel-line{border-radius:4px}
.dshc-im-caps__skel-line--title{width:52%;height:10px}
.dshc-im-caps__skel-line--text{width:78%;height:9px}
.dshc-im-capavatar{
  display:inline-flex;flex:none;align-items:center;justify-content:center;
  width:54px;height:54px;border-radius:50%;
  background:var(--dshc-raised);color:var(--dshc-im-accent);
}
`;
