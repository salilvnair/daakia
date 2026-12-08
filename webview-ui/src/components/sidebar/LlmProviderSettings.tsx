/**
 * LlmProviderSettings — AI provider configuration panel.
 * Tasks 4.1.6 (model selection UI), 4.1.10 (custom provider + API key management)
 *
 * Features:
 * - Toggle providers + models on/off (existing)
 * - Model pill-badge view showing enabled models per provider
 * - API key management: save/delete per provider (stored securely in SQLite)
 * - Custom provider form with endpoint URL, API key, model name, custom headers
 */
import { useState, useCallback, useEffect, useMemo } from 'react';
import { ButtonView, IconButtonView, TextInputView, ToggleSwitchView, ModalView } from '@salilvnair/dui';
import { useAiProvidersStore, type AiProviderConfig, type AiModelConfig } from '../../store/ai-providers-store';
import { useAiKeysStore } from '../../store/ai-keys-store';
import {
  PlusIcon, TrashIcon, ChevronDownIcon, ChevronRightIcon, KeyIcon, CopilotBrandIcon,
  RadioSelectIcon, CheckIcon,
  OpenAiProviderIcon, AnthropicProviderIcon, GeminiProviderIcon, DeepSeekProviderIcon,
  GrokProviderIcon, GroqProviderIcon, TogetherProviderIcon, MistralProviderIcon,
  OllamaProviderIcon, AzureOpenAiProviderIcon, DaakiaMockProviderIcon,
} from '../../icons';
import { PROVIDER_BRAND_COLORS } from '../../colors/daakia-colors';
import { ConfirmDialog } from '../shared';
import { postMsg } from '../../vscode';
import { AI_PROVIDERS } from '../ai/ai-providers';
import { logUiEvent } from '../../store/ui-audit-store';

const ACCENT = 'var(--color-protocol-ai)';

// ─── Provider brand meta — icon + accent color keyed by provider ID ───────────
type BrandIconProps = { size?: number };
type BrandMeta = { color: string; Icon: (props: BrandIconProps) => React.ReactElement };

const PROVIDER_BRAND_META: Record<string, BrandMeta> = {
  openai:         { color: PROVIDER_BRAND_COLORS.openai,         Icon: OpenAiProviderIcon },
  anthropic:      { color: PROVIDER_BRAND_COLORS.anthropic,      Icon: AnthropicProviderIcon },
  google:         { color: PROVIDER_BRAND_COLORS.google,         Icon: GeminiProviderIcon },
  deepseek:       { color: PROVIDER_BRAND_COLORS.deepseek,       Icon: DeepSeekProviderIcon },
  xai:            { color: PROVIDER_BRAND_COLORS.xai,            Icon: GrokProviderIcon },
  groq:           { color: PROVIDER_BRAND_COLORS.groq,           Icon: GroqProviderIcon },
  together:       { color: PROVIDER_BRAND_COLORS.together,       Icon: TogetherProviderIcon },
  mistral:        { color: PROVIDER_BRAND_COLORS.mistral,        Icon: MistralProviderIcon },
  ollama:         { color: PROVIDER_BRAND_COLORS.ollama,         Icon: OllamaProviderIcon },
  'azure-openai': { color: PROVIDER_BRAND_COLORS['azure-openai'], Icon: AzureOpenAiProviderIcon },
};

// ────────── Reusable sub-components ──────────

// ────────── API Key Manager ──────────

function ApiKeyManager({ providerId }: { providerId: string }) {
  const { hasKey, saveKey, deleteKey } = useAiKeysStore();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const stored = hasKey(providerId);

  const handleSave = () => {
    if (draft.trim()) {
      saveKey(providerId, draft.trim());
      setDraft('');
      setEditing(false);
    }
  };

  if (editing) {
    return (
      <div className="flex items-center gap-2 mt-2">
        <TextInputView
          type="password"
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={(e: React.KeyboardEvent) => { if (e.key === 'Enter') handleSave(); if (e.key === 'Escape') setEditing(false); }}
          placeholder="Paste API key..."
          size="sm"
          accentColor={ACCENT}
          style={{ flex: 1, fontFamily: 'monospace' }}
        />
        <ButtonView size="sm" variant="primary" accentColor={ACCENT} onClick={handleSave}>Save</ButtonView>
        <ButtonView size="sm" accentColor="var(--color-text-muted)" onClick={() => { setEditing(false); setDraft(''); }}>Cancel</ButtonView>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 mt-2">
      <KeyIcon size={12} style={{ color: stored ? ACCENT : 'var(--color-text-muted)' }} />
      {stored ? (
        <>
          <span className="text-[11px] text-[var(--color-text-muted)]">API key stored</span>
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded" style={{ backgroundColor: 'color-mix(in srgb, var(--color-protocol-ai) 10%, transparent)', color: ACCENT }}>••••••••</span>
          <ButtonView size="xs" accentColor={ACCENT} onClick={() => setEditing(true)}>Update</ButtonView>
          <ButtonView size="xs" accentColor="var(--color-error)" onClick={() => setConfirmDelete(true)}>Remove</ButtonView>
        </>
      ) : (
        <ButtonView size="xs" accentColor={ACCENT} onClick={() => setEditing(true)}>+ Add API key</ButtonView>
      )}
      {confirmDelete && (
        <ConfirmDialog
          title="Remove API Key"
          message={`Remove the stored API key for this provider? You will need to re-enter it to use this provider.`}
          confirmLabel="Remove"
          danger
          onConfirm={() => { deleteKey(providerId); setConfirmDelete(false); }}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </div>
  );
}

// ────────── Model Pill Badges ──────────
//
// PURPOSE SEPARATION:
//   Collapsed pills  → click = SET AS DEFAULT (select one model for AI requests)
//                      ✓ tick shown ONLY on the currently selected default model
//   Expanded pills   → click = TOGGLE enable/disable (controls what shows in AI tab)
//                      no ✓ tick (it's a toggle view, not a selection view)
//
// The caller decides mode by passing selectedModelId + the appropriate onPillClick handler.

function ModelPills({ models, accent = ACCENT, selectedModelId, onPillClick }: {
  models: AiModelConfig[];
  accent?: string;
  /** The model ID to show ✓ on. Only ONE pill gets a ✓. undefined = no ✓ anywhere. */
  selectedModelId?: string;
  /** Called on pill click — caller decides action (set-default or toggle-enabled) */
  onPillClick?: (modelId: string, modelName: string) => void;
}) {
  if (models.length === 0) return <p className="text-[11px] text-[var(--color-text-muted)] italic">No models</p>;

  return (
    <div className="flex flex-wrap gap-1.5 mt-1">
      {models.map(m => {
        const isSelected = m.id === selectedModelId;
        return (
          <button
            key={m.id}
            type="button"
            onClick={() => onPillClick?.(m.id, m.name)}
            title={isSelected ? `${m.name} — default model` : m.name}
            className="flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full cursor-pointer transition-all font-mono"
            style={
              isSelected
                ? { backgroundColor: 'var(--color-inverse-surface)', color: 'var(--color-inverse-text)', border: `1.5px solid ${accent}`, fontWeight: 600 }
                : m.enabled
                  ? { backgroundColor: `color-mix(in srgb, ${accent} 12%, transparent)`, color: accent, border: `1px solid color-mix(in srgb, ${accent} 28%, transparent)` }
                  : { backgroundColor: 'transparent', color: 'var(--color-text-muted)', border: '1px solid var(--color-surface-border)', opacity: 0.5 }
            }
          >
            {isSelected && <CheckIcon size={9} strokeWidth={3} className="flex-shrink-0" style={{ color: accent }} />}
            <span>{m.name}</span>
          </button>
        );
      })}
    </div>
  );
}

// ────────── Model Row (expanded list view) ──────────

function ModelRow({
  model, providerId, onDelete, isSelected, onSelect, accent = ACCENT,
}: {
  model: AiModelConfig;
  providerId: string;
  onDelete: () => void;
  /** Whether this model is the current default selection for its provider */
  isSelected: boolean;
  /** Called when the radio circle is clicked — sets this model as default */
  onSelect: () => void;
  accent?: string;
}) {
  const { updateModel, toggleModel } = useAiProvidersStore();
  const canSelect = model.enabled;

  return (
    <div className="flex items-center gap-2 py-1 group">
      <div className="w-[14px]" />
      <ToggleSwitchView checked={model.enabled} onChange={() => toggleModel(providerId, model.id)} accentColor={accent} size="xs" />
      <TextInputView value={model.name} onChange={e => updateModel(providerId, model.id, { name: e.target.value })} placeholder="Display name" size="sm" accentColor={accent} style={{ width: 140 }} />
      <TextInputView value={model.id} onChange={e => updateModel(providerId, model.id, { id: e.target.value })} placeholder="model-id" size="sm" accentColor={accent} style={{ flex: 1, fontFamily: 'monospace', fontSize: 11 }} />

      {/* Radio circle — select as default model. Disabled models can't be selected. */}
      <button
        type="button"
        onClick={canSelect ? onSelect : undefined}
        title={!canSelect ? 'Enable this model first to set it as default' : isSelected ? 'Default model' : 'Set as default model'}
        disabled={!canSelect}
        className={`p-1 rounded flex-shrink-0 transition-all ${
          isSelected
            ? 'opacity-100 cursor-default'
            : canSelect
              ? 'opacity-0 group-hover:opacity-60 hover:!opacity-100 cursor-pointer'
              : 'opacity-20 cursor-not-allowed'
        }`}
        style={{ color: isSelected ? accent : undefined }}
      >
        <RadioSelectIcon size={13} selected={isSelected} />
      </button>

      <IconButtonView size="sm" icon={<TrashIcon size={12} />} accentColor="var(--color-error)" className="opacity-0 group-hover:opacity-100" onClick={onDelete} />
    </div>
  );
}

// ────────── Provider Card ──────────

type ViewMode = 'pills' | 'list';

function ProviderCard({ provider }: { provider: AiProviderConfig }) {
  const { updateProvider, toggleProvider, removeProvider, toggleModel, addModel, removeModel, setDefaultProvider } = useAiProvidersStore();
  const { hasKey } = useAiKeysStore();
  const defaultProviderId = useAiProvidersStore(s => s.defaultProviderId);
  const defaultModelId = useAiProvidersStore(s => s.defaultModelId);
  const [expanded, setExpanded] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>('pills');
  const [deleteTarget, setDeleteTarget] = useState<{ type: 'provider' | 'model'; modelId?: string } | null>(null);

  // Resolve brand meta (icon + accent color) for this provider — falls back to generic AI accent
  const brand = PROVIDER_BRAND_META[provider.id];
  const accent = brand?.color ?? ACCENT;
  const BrandIcon = brand?.Icon ?? null;
  const isDefault = defaultProviderId === provider.id;

  const handleSetDefault = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    const firstEnabledModel = provider.models.find(m => m.enabled)?.id ?? provider.models[0]?.id ?? '';
    setDefaultProvider(provider.id, firstEnabledModel);
  }, [provider.id, provider.models, setDefaultProvider]);

  const handleAddModel = useCallback(() => {
    addModel(provider.id, { id: `new-model-${Date.now()}`, name: 'New Model', enabled: true });
    setExpanded(true);
    setViewMode('list');
  }, [provider.id, addModel]);

  const confirmDelete = useCallback(() => {
    if (!deleteTarget) return;
    if (deleteTarget.type === 'provider') removeProvider(provider.id);
    else if (deleteTarget.modelId) removeModel(provider.id, deleteTarget.modelId);
    setDeleteTarget(null);
  }, [deleteTarget, provider.id, removeProvider, removeModel]);

  return (
    <div className="rounded-lg overflow-hidden group/card" style={{ border: `1px solid color-mix(in srgb, ${accent} 30%, transparent)`, backgroundColor: 'transparent' }}>
      {/* Provider header row */}
      <div className="flex items-center gap-2 px-3 py-2 cursor-pointer hover:bg-[color-mix(in_srgb,var(--color-text-primary)_3%,transparent)] transition-colors" onClick={() => setExpanded(!expanded)}>
        {expanded
          ? <ChevronDownIcon size={12} style={{ color: accent }} className="flex-shrink-0" />
          : <ChevronRightIcon size={12} style={{ color: accent }} className="flex-shrink-0" />
        }
        <div onClick={e => e.stopPropagation()} className="flex items-center">
          <ToggleSwitchView checked={provider.enabled} onChange={() => { logUiEvent('settings.llm_provider_chg', { providerId: provider.id, enabled: !provider.enabled }); toggleProvider(provider.id); }} accentColor={accent} size="xs" />
        </div>
        {/* Brand icon */}
        {BrandIcon && (
          <div className="flex-shrink-0" onClick={e => e.stopPropagation()}>
            <BrandIcon size={18} />
          </div>
        )}
        {/* Editable fields live inside the row that toggles expansion, so their clicks must not
            bubble — otherwise clicking into the URL to edit it collapses the card underneath you. */}
        <div className="flex items-center gap-2 flex-1 min-w-0" onClick={e => e.stopPropagation()}>
          <TextInputView value={provider.name} onChange={e => updateProvider(provider.id, { name: e.target.value })} placeholder="Provider name" size="sm" accentColor={accent} style={{ width: 120 }} />
          <TextInputView value={provider.id} onChange={e => updateProvider(provider.id, { id: e.target.value })} placeholder="provider-id" size="sm" accentColor={accent} style={{ width: 100, fontFamily: 'monospace', fontSize: 11 }} />
          <TextInputView value={provider.baseUrl} onChange={e => updateProvider(provider.id, { baseUrl: e.target.value })} placeholder="https://api.example.com/v1" size="sm" accentColor={accent} style={{ flex: 1, fontFamily: 'monospace', fontSize: 11 }} />
        </div>
        <span className="text-[10px] text-[var(--color-text-muted)] flex-shrink-0 ml-1">{provider.models.length} model{provider.models.length !== 1 ? 's' : ''}</span>
        {/* Key-status dot — the API key manager itself only exists in the expanded body now,
            so the collapsed row still needs to answer "is this one configured?" at a glance. */}
        <span className="flex-shrink-0 flex items-center" title={hasKey(provider.id) ? 'API key stored' : 'No API key stored — expand to add one'}>
          <KeyIcon
            size={12}
            style={{ color: hasKey(provider.id) ? accent : 'var(--color-text-muted)', opacity: hasKey(provider.id) ? 1 : 0.35 }}
          />
        </span>
        {/* Default provider selector — always visible when default, shown on hover otherwise */}
        <button
          type="button"
          title={isDefault ? 'Default provider for all AI requests' : 'Set as default provider'}
          onClick={handleSetDefault}
          className={`p-1 rounded transition-opacity cursor-pointer flex-shrink-0 ${isDefault ? 'opacity-100' : 'opacity-0 group-hover/card:opacity-50 hover:!opacity-100'}`}
          style={{ color: isDefault ? accent : undefined }}
        >
          <RadioSelectIcon size={13} selected={isDefault} />
        </button>
        <IconButtonView size="sm" icon={<TrashIcon size={12} />} accentColor="var(--color-error)" className="opacity-60 hover:opacity-100" onClick={e => { e.stopPropagation(); setDeleteTarget({ type: 'provider' }); }} />
      </div>

      {/* Collapsed = the header row and nothing else: name, id, URL, model count, key status,
          default radio. Model pills and the API key manager used to render underneath even when
          collapsed, which made a "collapsed" card taller than the screen for providers with a
          large model list (Copilot ships well over a hundred). Both now live in the body. */}

      {/* API Key manager */}
      {expanded && (
        <div className="px-6 pb-2 pt-1">
          <ApiKeyManager providerId={provider.id} />
        </div>
      )}

      {/* Expanded model list */}
      {expanded && (
        <div className="border-t bg-[var(--color-overlay-subtle)] px-3 py-1.5" style={{ borderColor: `color-mix(in srgb, ${accent} 15%, transparent)` }}>
          {/* View mode toggle + Add model */}
          <div className="flex items-center gap-2 mb-1">
            <div className="w-[14px]" />
            <span className="text-[10px] uppercase tracking-wider flex-1" style={{ color: accent, opacity: 0.7 }}>Models</span>
            <div className="flex items-center gap-1 mr-1">
              {(['pills', 'list'] as ViewMode[]).map(m => (
                <ButtonView key={m} size="xs" accentColor={viewMode === m ? accent : 'var(--color-text-muted)'} onClick={() => setViewMode(m)}>
                  {m === 'pills' ? '● Badges' : '≡ List'}
                </ButtonView>
              ))}
            </div>
            <ButtonView size="xs" accentColor={accent} iconLeft={<PlusIcon size={11} />} onClick={handleAddModel}>Add</ButtonView>
          </div>

          {provider.models.length === 0 ? (
            <p className="text-[11px] text-[var(--color-text-muted)] py-2 pl-[14px] italic">No models configured.</p>
          ) : viewMode === 'pills' ? (
            /* Expanded badges: same as collapsed — click = select as default, ✓ on selected only */
            <div className="pl-[14px] pb-2">
              <ModelPills
                models={provider.models.filter(m => m.enabled)}
                accent={accent}
                selectedModelId={isDefault ? defaultModelId : undefined}
                onPillClick={(modelId) => setDefaultProvider(provider.id, modelId)}
              />
            </div>
          ) : (
            provider.models.map(m => (
              <ModelRow
                key={m.id}
                model={m}
                providerId={provider.id}
                onDelete={() => setDeleteTarget({ type: 'model', modelId: m.id })}
                isSelected={isDefault && m.id === defaultModelId}
                onSelect={() => setDefaultProvider(provider.id, m.id)}
                accent={accent}
              />
            ))
          )}
        </div>
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={deleteTarget.type === 'provider' ? 'Delete Provider' : 'Delete Model'}
          message={deleteTarget.type === 'provider' ? `Delete "${provider.name}" and all its models? This cannot be undone.` : `Delete this model? This cannot be undone.`}
          confirmLabel="Delete"
          danger
          onConfirm={confirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}

// ────────── Custom Provider Quick-Add Form ──────────

function CustomProviderForm({ onAdd }: { onAdd: (p: AiProviderConfig) => void }) {
  const [show, setShow] = useState(false);
  const [name, setName] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [modelId, setModelId] = useState('');
  const [modelName, setModelName] = useState('');

  const handleAdd = () => {
    if (!name.trim() || !baseUrl.trim()) return;
    logUiEvent('settings.llm_custom_add', { name: name.trim(), baseUrl: baseUrl.trim() });
    const id = `custom-${Date.now()}`;
    const models: AiModelConfig[] = modelId.trim()
      ? [{ id: modelId.trim(), name: modelName.trim() || modelId.trim(), enabled: true }]
      : [];
    onAdd({ id, name: name.trim(), baseUrl: baseUrl.trim(), enabled: true, models });
    setName(''); setBaseUrl(''); setModelId(''); setModelName('');
    setShow(false);
  };

  const canAdd = name.trim() && baseUrl.trim();

  return (
    <>
      <ButtonView
        size="md"
        variant="primary"
        accentColor={ACCENT}
        iconLeft={<PlusIcon size={12} />}
        onClick={() => setShow(true)}
      >
        Custom Provider
      </ButtonView>
      {show && (
        <ModalView
          open
          title="Add Custom Provider"
          subtitle="OpenAI-compatible endpoint"
          headerColor={ACCENT}
          size="md"
          onClose={() => setShow(false)}
          footerRight={
            <ButtonView
              size="md"
              variant="primary"
              accentColor={ACCENT}
              disabled={!canAdd}
              onClick={handleAdd}
            >
              Add Provider
            </ButtonView>
          }
        >
          <div className="flex flex-col gap-3 p-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="text-[11px] text-[var(--color-text-muted)] mb-1">Provider Name</p>
                <TextInputView value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Ollama" size="md" accentColor={ACCENT} style={{ width: '100%' }} />
              </div>
              <div>
                <p className="text-[11px] text-[var(--color-text-muted)] mb-1">Base URL</p>
                <TextInputView value={baseUrl} onChange={e => setBaseUrl(e.target.value)} placeholder="http://localhost:11434/v1" size="md" accentColor={ACCENT} style={{ width: '100%', fontFamily: 'monospace', fontSize: 11 }} />
              </div>
              <div>
                <p className="text-[11px] text-[var(--color-text-muted)] mb-1">Model Display Name</p>
                <TextInputView value={modelName} onChange={e => setModelName(e.target.value)} placeholder="Model display name" size="md" accentColor={ACCENT} style={{ width: '100%' }} />
              </div>
              <div>
                <p className="text-[11px] text-[var(--color-text-muted)] mb-1">Model ID</p>
                <TextInputView value={modelId} onChange={e => setModelId(e.target.value)} placeholder="e.g. llama3.2" size="md" accentColor={ACCENT} style={{ width: '100%', fontFamily: 'monospace', fontSize: 11 }} />
              </div>
            </div>
          </div>
        </ModalView>
      )}
    </>
  );
}

// ────────── DaakiaAI Mock Provider Card ──────────

const DAAKIA_MOCK_ACCENT = PROVIDER_BRAND_COLORS['daakia-mock'];

function DaakiaMockProviderCard({ provider }: { provider: AiProviderConfig }) {
  const { providers, addProvider, toggleProvider, setDefaultProvider, updateProvider } = useAiProvidersStore();
  const defaultProviderId = useAiProvidersStore(s => s.defaultProviderId);
  const defaultModelId = useAiProvidersStore(s => s.defaultModelId);
  const [expanded, setExpanded] = useState(false);

  const isDefault = defaultProviderId === 'daakia-mock';

  const handleToggle = useCallback(() => {
    const inStore = providers.find(p => p.id === 'daakia-mock');
    if (inStore) {
      toggleProvider('daakia-mock');
    } else {
      addProvider({ ...provider, enabled: false });
    }
  }, [providers, provider, addProvider, toggleProvider]);

  const handleSetDefault = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setDefaultProvider('daakia-mock', 'mock1-model');
  }, [setDefaultProvider]);

  const handleBaseUrlChange = useCallback((url: string) => {
    const inStore = providers.find(p => p.id === 'daakia-mock');
    if (!inStore) {
      addProvider({ ...provider, baseUrl: url });
    } else {
      updateProvider('daakia-mock', { baseUrl: url });
    }
  }, [providers, provider, addProvider, updateProvider]);

  return (
    <div className="rounded-lg overflow-hidden group/card" style={{ border: `1.5px solid color-mix(in srgb, ${DAAKIA_MOCK_ACCENT} 40%, transparent)`, backgroundColor: 'transparent' }}>
      {/* Header — this card had no expand/collapse at all, so its URL row and model pill were
          permanently on screen. It now matches the other two: one row collapsed, detail inside. */}
      <div className="flex items-center gap-2 px-3 py-2.5 cursor-pointer" onClick={() => setExpanded(!expanded)}>
        {expanded
          ? <ChevronDownIcon size={12} style={{ color: DAAKIA_MOCK_ACCENT }} className="flex-shrink-0" />
          : <ChevronRightIcon size={12} style={{ color: DAAKIA_MOCK_ACCENT }} className="flex-shrink-0" />
        }
        <div onClick={e => e.stopPropagation()} className="flex items-center">
          <ToggleSwitchView checked={provider.enabled} onChange={handleToggle} accentColor={DAAKIA_MOCK_ACCENT} size="xs" />
        </div>
        <DaakiaMockProviderIcon size={20} />
        <span className="text-[13px] font-semibold flex-shrink-0" style={{ color: DAAKIA_MOCK_ACCENT }}>DaakiaAI (Mock)</span>
        {/* baseUrl ships empty — the user points it at their own mock server — so say so rather
            than leaving a blank gap where every other card shows a URL. */}
        <span className="text-[11px] font-mono flex-1 truncate" style={{ color: 'var(--color-text-muted)', opacity: provider.baseUrl ? 1 : 0.55 }}>
          {provider.baseUrl || 'no server URL set — expand to configure'}
        </span>
        <span className="text-[10px] px-2 py-0.5 rounded-full font-medium flex-shrink-0" style={{ backgroundColor: `color-mix(in srgb, ${DAAKIA_MOCK_ACCENT} 15%, transparent)`, color: DAAKIA_MOCK_ACCENT }}>
          No API key needed
        </span>
        {/* Default provider selector */}
        <button
          type="button"
          title={isDefault ? 'Default provider for all AI requests' : 'Set as default provider'}
          onClick={handleSetDefault}
          className={`p-1 rounded transition-opacity cursor-pointer flex-shrink-0 ${isDefault ? 'opacity-100' : 'opacity-0 group-hover/card:opacity-50 hover:!opacity-100'}`}
          style={{ color: isDefault ? DAAKIA_MOCK_ACCENT : undefined }}
        >
          <RadioSelectIcon size={14} selected={isDefault} />
        </button>
      </div>

      {/* Description + BaseUrl config — expanded only */}
      {expanded && (
      <div className="px-4 pb-3 flex flex-col gap-2">
        <p className="text-[11px] text-[var(--color-text-muted)]">
          Routes AI requests to your locally running Daakia AI mock server (OpenAI-compatible).
          {isDefault && (
            <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded font-medium" style={{ backgroundColor: `color-mix(in srgb, ${DAAKIA_MOCK_ACCENT} 12%, transparent)`, color: DAAKIA_MOCK_ACCENT }}>
              ● Default
            </span>
          )}
        </p>

        {/* Mock AI server URL */}
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-[var(--color-text-muted)] flex-shrink-0 w-[110px]">Mock AI Server URL</span>
          <TextInputView
            value={provider.baseUrl}
            onChange={e => handleBaseUrlChange(e.target.value)}
            placeholder="http://localhost:8888/v1"
            size="sm"
            accentColor={DAAKIA_MOCK_ACCENT}
            style={{ flex: 1, fontFamily: 'monospace', fontSize: 11 }}
          />
        </div>

        {/* Model pills */}
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-[var(--color-text-muted)] flex-shrink-0 w-[110px]">Model</span>
          <button
            type="button"
            onClick={() => setDefaultProvider('daakia-mock', 'mock1-model')}
            className="flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-mono cursor-pointer transition-all"
            style={
              isDefault && defaultModelId === 'mock1-model'
                ? { backgroundColor: 'var(--color-inverse-surface)', color: 'var(--color-inverse-text)', border: `1.5px solid ${DAAKIA_MOCK_ACCENT}`, fontWeight: 600 }
                : { backgroundColor: `color-mix(in srgb, ${DAAKIA_MOCK_ACCENT} 12%, transparent)`, color: DAAKIA_MOCK_ACCENT, border: `1px solid color-mix(in srgb, ${DAAKIA_MOCK_ACCENT} 28%, transparent)` }
            }
          >
            {isDefault && defaultModelId === 'mock1-model' && (
              <CheckIcon size={9} strokeWidth={3} className="flex-shrink-0" style={{ color: DAAKIA_MOCK_ACCENT }} />
            )}
            <span>Mock Model 1</span>
          </button>
        </div>
      </div>
      )}
    </div>
  );
}

// ────────── Copilot Provider Card ──────────

const COPILOT_ACCENT = PROVIDER_BRAND_COLORS.copilot;
const AUTO_MODEL = { id: 'auto', name: 'Auto (Copilot chooses)' };

function CopilotProviderCard({ provider }: { provider: AiProviderConfig }) {
  const { providers, addProvider, toggleProvider, setDefaultProvider } = useAiProvidersStore();
  const defaultProviderId = useAiProvidersStore(s => s.defaultProviderId);
  const defaultModelId = useAiProvidersStore(s => s.defaultModelId);
  const [liveModels, setLiveModels] = useState<Array<{ id: string; name: string }>>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  // Collapsed by default like every other provider card — Copilot's model list is the longest
  // of them all, so starting it open was what buried the rest of the panel.
  const [expanded, setExpanded] = useState(false);

  const isDefault = defaultProviderId === 'copilot';

  // Fix toggle: if copilot isn't in the store yet (using COPILOT_DEFAULT_PROVIDER fallback),
  // add it first (as disabled) before toggling — avoids silent no-op from toggleProvider map
  const handleToggle = useCallback(() => {
    const inStore = providers.find(p => p.id === 'copilot');
    if (inStore) {
      toggleProvider('copilot');
    } else {
      // Not yet persisted — add with toggled state (was enabled:true by default, so now false)
      addProvider({ ...provider, enabled: false });
    }
  }, [providers, provider, addProvider, toggleProvider]);

  // Fetch live Copilot models from VS Code LM API on mount
  useEffect(() => {
    if (liveModels.length > 0) return;
    setLoadingModels(true);
    const handler = (evt: MessageEvent) => {
      const msg = evt.data as Record<string, unknown>;
      if (msg?.type === 'copilot:models') {
        const models = (msg.models as Array<{ id: string; name: string }>) ?? [];
        if (models.length > 0) setLiveModels(models.filter(m => m.id !== 'auto'));
        setLoadingModels(false);
        window.removeEventListener('message', handler);
      }
    };
    window.addEventListener('message', handler);
    postMsg({ type: 'copilot:models' });
    const cleanup = setTimeout(() => { setLoadingModels(false); window.removeEventListener('message', handler); }, 5000);
    return () => { clearTimeout(cleanup); window.removeEventListener('message', handler); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // "Auto" is always first — live VS Code models follow.
  // All Copilot models are always treated as enabled — we don't manage per-model
  // enable/disable for dynamic VS Code models. The pills are purely for selecting default.
  const displayModels = useMemo(() => {
    const autoEntry = { ...AUTO_MODEL, enabled: true };
    const rest = liveModels.length > 0
      ? liveModels.filter(m => m.id !== 'auto').map(m => ({ id: m.id, name: m.name, enabled: true }))
      : provider.models.filter(m => m.id !== 'auto').map(m => ({ id: m.id, name: m.name, enabled: true }));
    return [autoEntry, ...rest];
  }, [liveModels, provider.models]);

  const handleSetDefault = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    const defModel = provider.models.find(m => m.enabled)?.id ?? 'auto';
    setDefaultProvider('copilot', defModel);
  }, [provider.models, setDefaultProvider]);

  return (
    <div className="rounded-lg overflow-hidden border-2 group/card" style={{ borderColor: `color-mix(in srgb, ${COPILOT_ACCENT} 40%, transparent)`, backgroundColor: 'transparent' }}>
      {/* Header */}
      <div className="flex items-center gap-2 px-3 py-2.5 cursor-pointer" onClick={() => setExpanded(!expanded)}>
        {expanded ? <ChevronDownIcon size={12} style={{ color: COPILOT_ACCENT }} /> : <ChevronRightIcon size={12} style={{ color: COPILOT_ACCENT }} />}
        <div onClick={e => e.stopPropagation()} className="flex items-center">
          <ToggleSwitchView checked={provider.enabled} onChange={handleToggle} accentColor={COPILOT_ACCENT} size="xs" />
        </div>
        <CopilotBrandIcon size={20} />
        <span className="text-[13px] font-semibold flex-shrink-0" style={{ color: COPILOT_ACCENT }}>GitHub Copilot</span>
        <span className="text-[11px] font-mono flex-1 truncate text-[var(--color-text-muted)]">{provider.baseUrl}</span>
        <span className="text-[10px] text-[var(--color-text-muted)] flex-shrink-0">
          {loadingModels ? 'loading…' : `${displayModels.length} model${displayModels.length !== 1 ? 's' : ''}`}
        </span>
        <span className="text-[10px] px-2 py-0.5 rounded-full font-medium flex-shrink-0" style={{ backgroundColor: `color-mix(in srgb, ${COPILOT_ACCENT} 15%, transparent)`, color: COPILOT_ACCENT }}>
          No API key needed
        </span>
        {/* Default provider selector */}
        <button
          type="button"
          title={isDefault ? 'Default provider for all AI requests' : 'Set as default provider'}
          onClick={handleSetDefault}
          className={`p-1 rounded transition-opacity cursor-pointer flex-shrink-0 ${isDefault ? 'opacity-100' : 'opacity-0 group-hover/card:opacity-50 hover:!opacity-100'}`}
          style={{ color: isDefault ? COPILOT_ACCENT : undefined }}
        >
          <RadioSelectIcon size={14} selected={isDefault} />
        </button>
      </div>

      {/* Body — expanded only. Copilot exposes well over a hundred models via the VS Code LM
          API, and rendering that pill wall under a *collapsed* card pushed every other provider
          off the bottom of the panel. Collapsed is now strictly the one header row above. */}
      {expanded && (
        <div className="px-4 pb-2 text-[11px] text-[var(--color-text-muted)]">
          Uses your active GitHub Copilot subscription via VS Code's Language Model API.
          {isDefault && (
            <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded font-medium" style={{ backgroundColor: `color-mix(in srgb, ${COPILOT_ACCENT} 12%, transparent)`, color: COPILOT_ACCENT }}>
              ● Default
            </span>
          )}
        </div>
      )}

      {/* Expanded model list — click a model to set it as the default Copilot model */}
      {expanded && (
        <div className="border-t px-4 py-2" style={{ borderColor: `color-mix(in srgb, ${COPILOT_ACCENT} 20%, transparent)` }}>
          <p className="text-[10px] uppercase tracking-wider mb-2" style={{ color: COPILOT_ACCENT }}>
            {loadingModels ? 'Loading models from VS Code…' : 'Available Models — click to select default'}
          </p>
          <ModelPills
            models={displayModels}
            accent={COPILOT_ACCENT}
            selectedModelId={isDefault ? defaultModelId : undefined}
            onPillClick={(modelId) => setDefaultProvider('copilot', modelId)}
          />
        </div>
      )}
    </div>
  );
}

// ────────── Main Component ──────────

// Default copilot provider config — used when stored providers don't include copilot yet
const COPILOT_DEFAULT_PROVIDER: AiProviderConfig = (() => {
  const def = AI_PROVIDERS.find(p => p.id === 'copilot')!;
  return {
    id: 'copilot',
    name: 'GitHub Copilot',
    baseUrl: def?.baseUrl ?? 'vscode://copilot',
    enabled: true,
    models: (def?.models ?? []).map(m => ({ id: m.id, name: m.name, enabled: true })),
  };
})();

// Default DaakiaAI Mock provider config — shown above Copilot, no API key needed
const DAAKIA_MOCK_DEFAULT_PROVIDER: AiProviderConfig = (() => {
  const def = AI_PROVIDERS.find(p => p.id === 'daakia-mock')!;
  return {
    id: 'daakia-mock',
    name: 'DaakiaAI (Mock)',
    baseUrl: def?.baseUrl ?? '',
    enabled: true,
    models: (def?.models ?? []).map(m => ({ id: m.id, name: m.name, enabled: true })),
  };
})();

export function LlmProviderSettings() {
  const { providers, loaded, addProvider, seedDefaults } = useAiProvidersStore();
  const { loadKeys } = useAiKeysStore();
  const [resetConfirm, setResetConfirm] = useState(false);

  // Load key status on mount
  useEffect(() => { loadKeys(); }, [loadKeys]);

  const handleReset = useCallback(() => {
    seedDefaults();
    setResetConfirm(false);
  }, [seedDefaults]);

  // Resolve daakia-mock provider — always shown above Copilot even if not yet in stored providers
  const daakiaMockProvider = useMemo(
    () => providers.find(p => p.id === 'daakia-mock') ?? DAAKIA_MOCK_DEFAULT_PROVIDER,
    [providers],
  );

  // Resolve copilot provider — always shown at top even if not yet in stored providers
  const copilotProvider = useMemo(
    () => providers.find(p => p.id === 'copilot') ?? COPILOT_DEFAULT_PROVIDER,
    [providers],
  );

  // All other providers (non-copilot, non-daakia-mock) for the regular list
  const otherProviders = useMemo(
    () => providers.filter(p => p.id !== 'copilot' && p.id !== 'daakia-mock'),
    [providers],
  );

  return (
    <div className="flex flex-col h-full">
      {/* Pill tab header */}
      <div className="border-b border-[var(--color-surface-border)] pt-3">
        <div className="flex items-center gap-0 px-[24px]">
          <span className="px-3 py-2 text-[12px] border-b-2 font-medium" style={{ borderColor: ACCENT, color: ACCENT }}>
            Providers &amp; Models
          </span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto [scrollbar-gutter:stable] px-[24px] py-4">
        <div className="flex flex-col gap-4">
          <div>
            <p className="text-[13px] font-medium text-[var(--color-text-primary)]">AI Providers</p>
            <p className="text-[11px] text-[var(--color-text-muted)] mt-0.5">
              Configure providers and models. Toggle on/off, add API keys, or add custom OpenAI-compatible endpoints.
            </p>
          </div>

          {/* Action bar */}
          <div className="flex items-center gap-2 flex-wrap">
            <CustomProviderForm onAdd={addProvider} />
            <ButtonView size="md" variant="primary" accentColor="var(--color-error)" onClick={() => setResetConfirm(true)}>
              Reset to Defaults
            </ButtonView>
          </div>

          {/* Provider list — DaakiaAI Mock first, then Copilot, then others */}
          {!loaded ? (
            <p className="text-[12px] text-[var(--color-text-muted)] py-4">Loading providers...</p>
          ) : (
            <div className="flex flex-col gap-2">
              {/* DaakiaAI Mock — pinned above Copilot, no API key needed, routes to local mock AI server */}
              <DaakiaMockProviderCard provider={daakiaMockProvider} />

              {/* GitHub Copilot — always second, no API key needed */}
              <CopilotProviderCard provider={copilotProvider} />

              {/* All other providers */}
              {otherProviders.map(p => (
                <ProviderCard key={p.id} provider={p} />
              ))}

              {/* If no other providers configured */}
              {otherProviders.length === 0 && (
                <p className="text-[11px] text-[var(--color-text-muted)] py-2 italic">
                  No other providers configured. Add API keys above or add a custom provider.
                </p>
              )}
            </div>
          )}

          {/* Info */}
          <div className="p-3 rounded-md border" style={{ backgroundColor: 'color-mix(in srgb, var(--color-sidebar-collections) 6%, transparent)', borderColor: 'color-mix(in srgb, var(--color-sidebar-collections) 15%, transparent)' }}>
            <p className="text-[12px] font-medium mb-1" style={{ color: ACCENT }}>API Keys</p>
            <ul className="text-[11px] text-[var(--color-text-muted)] space-y-1">
              <li>• Keys are stored securely in the OS keychain (macOS Keychain / Windows Credential Store / Linux Secret Service) — never in plain text</li>
              <li>• Keys are automatically injected into requests — you don't need to paste them each time</li>
              <li>• GitHub Copilot: no API key needed — uses your active Copilot subscription via VS Code</li>
              <li>• For Ollama / LM Studio: no API key needed, just set the base URL</li>
            </ul>
          </div>
        </div>
      </div>

      {resetConfirm && (
        <ConfirmDialog
          title="Reset to Defaults"
          message="This will replace all provider and model settings with the built-in defaults. Custom providers will be lost."
          confirmLabel="Reset"
          danger
          onConfirm={handleReset}
          onCancel={() => setResetConfirm(false)}
        />
      )}
    </div>
  );
}
