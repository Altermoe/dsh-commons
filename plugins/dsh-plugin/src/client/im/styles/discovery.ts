export const DISCOVERY_CSS = `
.dshc-im-discovery-results{display:grid;gap:8px;padding:10px 12px}
.dshc-im-discovery-card{
  min-width:0;overflow:hidden;border-radius:14px;background:var(--dsw-alias-bg-layer-1);
}
.dshc-im-discovery-attribution,.dshc-im-discovery-source-status{
  display:grid;gap:8px;margin:0;padding:0 14px 10px;list-style:none;
  font-size:12px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;
}
.dshc-im-discovery-attribution li{
  display:grid;gap:2px;padding-top:8px;border-top:1px solid var(--dshc-im-hairline);
}
.dshc-im-discovery-attribution strong{color:var(--dsw-alias-label-primary);font-weight:600}
.dshc-im-discovery-tags{color:var(--dshc-im-accent)}
.dshc-im-discovery-error{color:var(--dshc-im-danger)}
p.dshc-im-discovery-error{margin:0;padding:10px 14px;font-size:13px}
.dshc-im-discovery-actions{display:flex;flex-wrap:wrap;gap:4px;padding:0 8px 8px}
`;
