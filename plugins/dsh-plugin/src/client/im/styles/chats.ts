/**
 * Chats-tab stylesheet: search entry, folder capsules, story strip, the dense
 * conversation rows, community rows and the capability-channel block.
 *
 * Hand-authored structure on top of the shared IM primitives. Colours resolve
 * through host `--dsw-*` tokens (light/dark and accent stay owned by the host);
 * the only literal colours are content colours delivered inline by the
 * payload (story gradients, avatars). All selectors carry the `dshc-im-`
 * namespace and are validated by `im-css.spec.ts`.
 * @module
 */

export const CHATS_CSS = `
/* -- Tab body ------------------------------------------------------------- */
.dshc-im-chats{
  display:flex;flex:1;min-height:0;flex-direction:column;
  /* Keep the last row reachable above the floating compose button. */
  padding-bottom:86px;
}
.dshc-im-chats--archived{padding-bottom:8px}
.dshc-im-chats>.dshc-im-empty{flex:1}

/* -- Search entry (a button that looks like the search field) ------------- */
.dshc-im-chats__search{
  display:flex;width:100%;align-items:center;gap:8px;min-height:38px;
  padding:0 12px;border:0;border-radius:19px;
  background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-tertiary);
  font:inherit;font-size:14px;text-align:left;cursor:pointer;
}
.dshc-im-chats__search:hover{background:var(--dsw-alias-interactive-bg-hover)}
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
  background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);cursor:pointer;
}
.dshc-im-folderbar__edit:hover{background:var(--dsw-alias-interactive-bg-hover)}

/* -- Story strip ---------------------------------------------------------- */
.dshc-im-stories{
  display:flex;flex:none;gap:6px;padding:4px 12px 8px;
  overflow-x:auto;overflow-y:hidden;scrollbar-width:none;overscroll-behavior-x:contain;
}
.dshc-im-stories::-webkit-scrollbar{display:none}
.dshc-im-story{
  display:flex;flex:none;width:68px;flex-direction:column;align-items:center;gap:5px;
  padding:0;border:0;background:transparent;color:inherit;font:inherit;cursor:pointer;
}
.dshc-im-story__avatar{position:relative;display:inline-flex;flex:none}
.dshc-im-story__add{
  position:absolute;right:-3px;bottom:-3px;
  display:inline-flex;align-items:center;justify-content:center;
  width:20px;height:20px;border-radius:50%;
  background:var(--dshc-im-accent);color:var(--dshc-im-accent-fg);
  border:2px solid var(--dsw-alias-bg-base);
}
.dshc-im-story__count{
  position:absolute;right:-5px;top:-5px;min-width:18px;height:18px;padding:0 4px;
  border-radius:9px;background:var(--dshc-im-accent);color:var(--dshc-im-accent-fg);
  border:2px solid var(--dsw-alias-bg-base);
  font-size:10px;font-weight:700;line-height:18px;text-align:center;
}
.dshc-im-story__name{
  max-width:100%;font-size:11px;color:var(--dsw-alias-label-secondary);
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
}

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
.dshc-im-chatrow:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshc-im-chatrow:active{background:var(--dsw-alias-interactive-bg-active)}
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
  background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer;
}
.dshc-im-chatrow__more:hover{background:var(--dsw-alias-interactive-bg-active)}
.dshc-im-chatrow__chev{
  display:inline-flex;flex:none;align-items:center;justify-content:center;align-self:center;
  width:34px;height:36px;margin-right:4px;padding:0;border:0;border-radius:10px;
  background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer;
}
.dshc-im-chatrow__chev:hover{background:var(--dsw-alias-interactive-bg-active)}
.dshc-im-chatrow--community .dshc-im-chatrow__title{font-weight:600}

/* Nested community chats keep the rail but shrink the avatar and the gap. */
.dshc-im-chatrow--sub{min-height:56px}
.dshc-im-chatrow--sub .dshc-im-chatrow__main{padding-left:28px;gap:8px}
.dshc-im-chatrow--sub::after{left:68px}
.dshc-im-chatrow--sub .dshc-im-chatrow__title{font-size:14px}
.dshc-im-chatrow--sub .dshc-im-chatrow__excerpt{font-size:12px}
.dshc-im-chatrow--sub .dshc-im-chatrow__more{width:28px;height:28px}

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
.dshc-im-caps__note{
  margin:0;padding:8px 14px;font-size:11px;line-height:1.4;
  color:var(--dsw-alias-label-tertiary);
}
.dshc-im-caps__skel{display:flex;flex-direction:column}
.dshc-im-caps__skel-line{border-radius:4px}
.dshc-im-caps__skel-line--title{width:52%;height:10px}
.dshc-im-caps__skel-line--text{width:78%;height:9px}
.dshc-im-capavatar{
  display:inline-flex;flex:none;align-items:center;justify-content:center;
  width:54px;height:54px;border-radius:50%;
  background:var(--dsw-alias-bg-layer-2);color:var(--dshc-im-accent);
}
`;
