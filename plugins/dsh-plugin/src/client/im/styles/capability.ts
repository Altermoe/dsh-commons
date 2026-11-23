/**
 * Capability-channel screens: read-only channel post, enable action, channel
 * hero/info page and the padded wrappers around the pre-existing capability
 * sections (tools/invoke/admin).
 * @module
 */

export const CAPABILITY_CSS = `
.dshc-im-readonly{
  display:flex;flex:none;align-items:center;gap:8px;justify-content:center;
  padding:12px 14px;background:var(--dsw-alias-bg-base);
  border-top:1px solid var(--dshc-im-hairline);
  font-size:12px;color:var(--dsw-alias-label-tertiary);
}
.dshc-im-post{
  display:flex;flex-direction:column;gap:8px;margin:10px 12px;padding:14px;border-radius:16px;
  background:var(--dsw-alias-bg-layer-1);
}
.dshc-im-post__author{display:flex;align-items:center;gap:6px;font-size:13px;font-weight:600}
.dshc-im-post__name{color:var(--dshc-im-accent)}
.dshc-im-post__text{margin:0;font-size:14px;line-height:1.45;white-space:pre-wrap;overflow-wrap:anywhere}
.dshc-im-post__chips{display:flex;flex-wrap:wrap;gap:5px}
.dshc-im-post__action{display:flex;flex-direction:column;gap:6px;padding:0 14px 8px;align-items:flex-start}
.dshc-im-pad{padding:10px 14px}
.dshc-im-pad--legacy{padding:0 12px 16px}
.dshc-im-commons-copy{
  min-width:0;margin:0;line-height:1.45;overflow-wrap:anywhere;
}
.dshc-im-commons-details{
  min-width:0;padding:8px 10px;border:1px solid var(--dshc-im-hairline);
  border-radius:9px;font-size:12px;overflow-wrap:anywhere;
}
.dshc-im-commons-details>summary{cursor:pointer;font-weight:600}
.dshc-im-commons-details[open]>summary{margin-bottom:8px}
.dshc-im-commons-details>.dshc-u-field{margin-top:8px}
.dshc-im-commons-fields{
  display:flex;flex-direction:column;gap:8px;min-width:0;margin:0;padding:0;border:0;
}
.dshc-im-commons-fields[hidden]{display:none}
.dshc-im-commons-check{display:flex;align-items:center;gap:6px;padding-bottom:8px;cursor:pointer}
.dshc-im-commons-check>input{accent-color:var(--dshc-im-accent)}
.dshc-im-commons-tabs .dshc-im-chips{flex-wrap:wrap;padding:0}
.dshc-im-channelhero{
  display:flex;flex:none;flex-direction:column;align-items:center;gap:6px;
  padding:18px 16px 10px;text-align:center;
}
.dshc-im-channelhero__title{
  display:flex;align-items:center;gap:5px;margin:2px 0 0;font-size:19px;font-weight:700;
  overflow-wrap:anywhere;
}
.dshc-im-channelactions{
  display:flex;flex:none;align-items:stretch;justify-content:center;gap:8px;padding:4px 14px 10px;
}
.dshc-im-channelaction{
  display:flex;flex:1;min-width:0;flex-direction:column;align-items:center;gap:4px;
  padding:9px 4px;border:0;border-radius:12px;background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-secondary);font:inherit;font-size:11px;cursor:pointer;
}
.dshc-im-channelaction:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshc-im-channelaction--on{color:var(--dshc-im-accent)}
.dshc-im-channelbody{display:flex;flex-direction:column;flex:1;min-height:0;overflow-y:auto;padding-bottom:20px}
.dshc-im-members{display:flex;flex-direction:column;padding:4px 0}
.dshc-im-members>.dshc-im-row+.dshc-im-row{border-top:1px solid var(--dshc-im-hairline)}
`;
