/**
 * Panel styling. One static stylesheet rendered with the panel root; every rule
 * uses host theme tokens so light and dark mode stay owned by the theme package.
 * @module
 */
import type { CSSProperties } from 'react';

/** Panel stylesheet, injected once by the panel root. */
export const PANEL_CSS = `
.dshc-root{display:flex;flex-direction:column;box-sizing:border-box;height:100%;min-height:0;color:var(--dsw-alias-label-primary);font:var(--dsw-font-s-14);background:var(--dsw-alias-bg-base)}
.dshc-status{display:flex;flex:none;flex-direction:column;gap:4px;padding:10px 12px;background:var(--dsw-alias-bg-layer-1);border-bottom:0.5px solid var(--dsw-alias-border-l3)}
.dshc-line{display:flex;align-items:center;gap:6px;min-width:0}
.dshc-spacer{margin-left:auto}
.dshc-scroll{display:flex;flex:1 1 auto;flex-direction:column;gap:14px;box-sizing:border-box;min-height:0;padding:12px;overflow-y:auto}
.dshc-section{display:flex;flex-direction:column;gap:8px;min-width:0}
.dshc-head{display:flex;align-items:center;gap:8px}
.dshc-title{margin:0;font:var(--dsw-font-xs-strong-13)}
.dshc-subtitle{margin:0;font:var(--dsw-font-s-strong-14)}
.dshc-muted{color:var(--dsw-alias-label-tertiary);font:var(--dsw-font-xxs-12)}
.dshc-warn{color:var(--dsw-alias-state-warn-label);font:var(--dsw-font-xxs-12)}
.dshc-code{font-size:var(--dsw-font-xxs-12-font-size);overflow-wrap:anywhere}
.dshc-json{box-sizing:border-box;max-height:220px;margin:0;padding:8px;overflow:auto;color:var(--dsw-alias-label-secondary);font-family:var(--dsw-font-family);font-size:var(--dsw-font-xxs-12-font-size);white-space:pre-wrap;overflow-wrap:anywhere;background:var(--dsw-alias-markdown-code-block);border-radius:var(--dsw-radius-sm)}
.dshc-banner{display:flex;flex-direction:column;gap:6px;padding:10px;background:var(--dsw-alias-bg-layer-1);border:0.5px solid var(--dsw-alias-state-warn-primary);border-radius:var(--dsw-radius-md)}
.dshc-error{display:flex;flex-direction:column;gap:6px;padding:8px 10px;background:var(--dsw-alias-state-error-secondary);border-radius:var(--dsw-radius-sm)}
.dshc-error-code{color:var(--dsw-alias-state-error-primary);font:var(--dsw-font-xxs-strong-12)}
.dshc-state{margin:0;padding:8px 0;color:var(--dsw-alias-label-tertiary);font:var(--dsw-font-xxs-12)}
.dshc-rows,.dshc-list{display:flex;flex-direction:column;gap:4px;margin:0;padding:0;list-style:none}
.dshc-row,.dshc-list-item{display:flex;flex-direction:column;gap:3px;box-sizing:border-box;width:100%;padding:7px 8px;text-align:left;color:var(--dsw-alias-label-primary);font:inherit;background:transparent;border:0.5px solid transparent;border-radius:var(--dsw-radius-sm)}
.dshc-row{cursor:pointer}
.dshc-list-item{background:var(--dsw-alias-bg-layer-1)}
@media (hover:hover){.dshc-row:hover{background:var(--dsw-alias-interactive-bg-hover)}}
.dshc-row-active{background:var(--dsw-alias-interactive-bg-active);border-color:var(--dsw-alias-border-selected)}
.dshc-row-title{font:var(--dsw-font-xs-13);overflow-wrap:anywhere}
.dshc-node-name{font:var(--dsw-font-xs-strong-13)}
.dshc-badge{flex:none;padding:0 5px;color:var(--dsw-alias-label-secondary);font:var(--dsw-font-xxxs-11);background:var(--dsw-alias-bg-layer-2);border-radius:var(--dsw-radius-xs)}
.dshc-dot{flex:none;width:7px;height:7px;border-radius:50%;corner-shape:round}
.dshc-dot-on{background:var(--dsw-alias-state-success-primary)}
.dshc-dot-off{background:var(--dsw-alias-state-error-primary)}
.dshc-dot-unknown{background:var(--dsw-alias-state-idle-primary)}
.dshc-btn{flex:none;padding:3px 9px;color:var(--dsw-alias-label-primary);font:var(--dsw-font-xxs-12);background:var(--dsw-alias-button-ghost-active-fill);border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-sm);cursor:pointer}
@media (hover:hover){.dshc-btn:hover{background:var(--dsw-alias-button-ghost-active-hover)}}
.dshc-btn:disabled{opacity:0.55;cursor:default}
.dshc-btn-primary{color:var(--dsw-alias-label-primary-foreground);background:var(--dsw-alias-button-primary-fill);border-color:transparent}
.dshc-btn-small{padding:2px 7px}
.dshc-input,.dshc-select,.dshc-textarea{box-sizing:border-box;width:100%;padding:5px 7px;color:var(--dsw-alias-label-primary);font:var(--dsw-font-xxs-12);background:var(--dsw-alias-bg-layer-1);border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-sm)}
.dshc-textarea{min-height:64px;resize:vertical;font-family:var(--dsw-font-family)}
.dshc-input:focus-visible,.dshc-select:focus-visible,.dshc-textarea:focus-visible{outline:none;border-color:var(--dsw-alias-border-selected)}
.dshc-field{display:flex;flex-direction:column;gap:3px;min-width:0}
.dshc-field-label{color:var(--dsw-alias-label-tertiary);font:var(--dsw-font-xxs-12)}
.dshc-form{display:flex;flex-direction:column;gap:8px;padding:8px;background:var(--dsw-alias-bg-layer-1);border-radius:var(--dsw-radius-md)}
.dshc-kv{display:flex;gap:8px;min-width:0}
.dshc-kv-label{flex:none;width:74px;color:var(--dsw-alias-label-tertiary);font:var(--dsw-font-xxs-12)}
.dshc-kv-value{min-width:0;overflow-wrap:anywhere;font:var(--dsw-font-xxs-12)}
.dshc-detail{display:flex;flex-direction:column;gap:8px}
.dshc-detail-title{margin:0;font:var(--dsw-font-s-strong-14);overflow-wrap:anywhere}
.dshc-detail-description{margin:0;color:var(--dsw-alias-label-secondary);font:var(--dsw-font-xxs-12);white-space:pre-wrap;overflow-wrap:anywhere}
.dshc-actions{display:flex;flex-wrap:wrap;gap:6px;align-items:center;min-width:0}
.dshc-tabs{display:flex;gap:4px;flex-wrap:wrap}
`;

/** Header button styling; the panel stylesheet only exists while the tab is open. */
export const HEADER_BUTTON_STYLE: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '5px',
  height: '24px',
  padding: '0 8px',
  color: 'var(--dsw-alias-label-secondary)',
  font: 'var(--dsw-font-xxs-12)',
  background: 'transparent',
  border: '0.5px solid var(--dsw-alias-border-l3)',
  borderRadius: 'var(--dsw-radius-sm)',
  cursor: 'pointer',
};
