export const ONBOARDING_CSS = `
.dshc-im-guide,.dshc-im-guide-card{
  display:flex;flex-direction:column;gap:10px;min-width:0;
  overflow-wrap:anywhere;
}
.dshc-im-guide{padding:14px 12px;align-items:stretch}
.dshc-im-guide-card{
  margin:8px 12px;padding:12px;border-radius:var(--dsw-radius-md);
  border:1px solid var(--dsw-alias-border-l3);background:var(--dsw-alias-bg-layer-1);
}
.dshc-im-guide__heading,.dshc-im-guide__subheading{
  margin:0;line-height:1.2;color:var(--dsw-alias-label-primary);
}
.dshc-im-guide__heading{font-size:18px;font-weight:700}
.dshc-im-guide__subheading{font-size:15px;font-weight:650}
.dshc-im-guide p,.dshc-im-guide-card p{margin:0;line-height:1.45}
.dshc-im-guide__hint{
  margin:0;padding:6px 12px;color:var(--dsw-alias-label-secondary);line-height:1.45;
  font-size:12px;overflow-wrap:anywhere;
}
.dshc-im-guide__note,.dshc-im-guide__steps span{
  color:var(--dsw-alias-label-secondary);font-size:12px;
}
.dshc-im-guide-card__actions,.dshc-im-guide__form,.dshc-im-guide__result{
  display:flex;flex-direction:column;gap:6px;min-width:0;
}
.dshc-im-guide .dshc-im-field{padding:2px 0}
.dshc-im-guide .dshc-im-button,.dshc-im-guide-card .dshc-im-button{
  padding-block:5px;white-space:normal;overflow-wrap:anywhere;
}
.dshc-im-guide .dshc-im-button--filled,.dshc-im-guide-card .dshc-im-button--filled{
  --dshc-focus:var(--dshc-solid-fg);
  background:var(--dshc-solid-bg);color:var(--dshc-solid-fg);
}
.dshc-im-guide .dshc-im-button--filled:hover,.dshc-im-guide-card .dshc-im-button--filled:hover{
  background:var(--dshc-solid-hover);filter:none;
}
.dshc-im-guide .dshc-im-button--text,.dshc-im-guide-card .dshc-im-button--text{
  color:var(--dsw-alias-label-primary);
}
.dshc-im-guide :is(.dshc-im-button--text,.dshc-im-guide__link){align-self:start;text-align:start}
.dshc-im-guide__link{
  color:var(--dsw-alias-label-primary);text-decoration:underline;padding-block:5px;
}
.dshc-im-guide__diagram{
  margin:0;padding:10px;display:grid;gap:6px;justify-items:center;text-align:center;
  border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-secondary);font-size:12px;
}
.dshc-im-guide__diagram svg{max-width:100%;height:auto}
.dshc-im-guide__details,.dshc-im-guide__result,.dshc-im-guide__command,.dshc-im-guide__sample{
  border:1px solid var(--dsw-alias-border-l3);
  border-radius:var(--dsw-radius-sm);padding:8px 10px;
}
.dshc-im-guide__details p,.dshc-im-guide__details .dshc-im-guide__command{margin-block:8px}
.dshc-im-guide__details summary{cursor:pointer;font-weight:600}
.dshc-im-guide__steps{margin:8px 0 0;padding-inline-start:20px}
.dshc-im-guide__steps li{margin-block:4px}
.dshc-im-guide__steps li[aria-current="step"]{font-weight:700}
.dshc-im-guide__command{
  display:flex;flex-direction:column;gap:3px;align-items:start;background:var(--dsw-alias-bg-layer-1);
}
.dshc-im-guide__command code,.dshc-im-guide__sample{white-space:pre-wrap;overflow-wrap:anywhere}
.dshc-im-guide__command [role="status"]{color:var(--dsw-alias-label-secondary);font-size:12px}
.dshc-im-guide__command [role="status"]:empty{height:0}
.dshc-im-guide__messages{display:flex;gap:8px;flex-direction:column}
.dshc-im-guide__messages [role="status"] .dshc-im-guide__bubble{width:fit-content}
.dshc-im-guide__bubble{
  min-width:0;max-width:92%;padding:8px 10px;border-radius:12px;
  background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);
}
.dshc-im-guide__bubble--own{
  align-self:end;background:var(--dsw-alias-interactive-bg-active);
}
.dshc-im-guide__bubble p{white-space:pre-wrap}
`;
