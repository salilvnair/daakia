/**
 * How a Git Sync remote looks wherever it appears — its card in Settings, its
 * row in the share dialog, its group in the workspace menu, the chips on a
 * workspace shared to it — so one team is one colour throughout.
 */
import { MAIN_REMOTE } from '../../store/workspace-store';

/* Theme colours, so they follow light and dark. */
const TEAM_COLORS = [
  'var(--color-warning)',
  'var(--color-protocol-websocket)',
  'var(--color-protocol-graphql)',
  'var(--color-info)',
  'var(--color-success)',
  'var(--color-protocol-grpc)',
];

/** A team's colour by its place among the teams; your own remote has the workspace colour. */
export function remoteColor(id: string, allIds: string[]): string {
  if (id === MAIN_REMOTE) return 'var(--color-workspace)';
  const teams = allIds.filter(r => r !== MAIN_REMOTE);
  const at = Math.max(0, teams.indexOf(id));
  return TEAM_COLORS[at % TEAM_COLORS.length];
}

/** "Ana Ruiz" → "AR", "dev" → "DE". */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (parts[0] ?? '?').slice(0, 2).toUpperCase();
}

/** A person's avatar colour, the same on every screen. */
export function personColor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return TEAM_COLORS[h % TEAM_COLORS.length];
}
