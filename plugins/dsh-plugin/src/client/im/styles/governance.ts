export const GOVERNANCE_CSS = /* css */ `
.dshc-im-governance-form,.dshc-im-governance-card{
  display:grid;gap:12px;min-inline-size:0;
}
fieldset.dshc-im-governance-form{margin:0;padding:0;border:0}
.dshc-im-governance-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dshc-im-governance-actions .dshc-im-button[aria-pressed=true]{
  color:var(--dshc-solid-fg);background:var(--dshc-solid-bg);text-decoration:underline;
}
.dshc-im-governance-card p,.dshc-im-governance-title,.dshc-im-governance-copy{
  margin:0;white-space:pre-wrap;overflow-wrap:anywhere;
}
.dshc-im-governance-title{font-size:1em;font-weight:650}
.dshc-im-governance-gallery{
  display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;text-align:center;
}
.dshc-im-governance-gallery figure{
  display:grid;justify-items:center;align-content:start;gap:8px;margin:0;overflow-wrap:anywhere;
}
.dshc-im-governance-avatar,.dshc-im-governance-gallery .dshc-im-avatar{
  display:grid;inline-size:min(100%,88px);block-size:auto;aspect-ratio:1;border-radius:16px;object-fit:cover;
}
.dshc-im-governance-dates{
  display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:4px 12px;margin:0;
}
.dshc-im-governance-dates dd{margin:0;text-align:end;overflow-wrap:anywhere}
`;
