export const DEFAULT_CHARACTER_AVATAR = '/characters/sectario.png';

export interface CharacterAvatarOption {
  url: string;
  label: string;
}

export const CHARACTER_AVATAR_OPTIONS: readonly CharacterAvatarOption[] = [
  { url: '/characters/ancalagon.png', label: 'Ancalagon (Quaker / Heraldo)' },
  { url: '/characters/enanimus.png', label: 'Enanimus (Profeta)' },
  { url: '/characters/denoxx.png', label: 'Denoxx (Profeta)' },
  { url: '/characters/longhinus.png', label: 'Longhinus (Profeta)' },
  { url: '/characters/teddy.png', label: 'Teddy / Afol86 (Voz del Abismo)' },
  { url: '/characters/phillip.png', label: 'Phillip / Unknown-t20 (Portador de Ceniza)' },
  { url: '/characters/ryu.png', label: 'Ryuu (Guerrero del Vacío)' },
  { url: '/characters/sectario.png', label: 'Sectario (Estándar / Iniciado)' },
];

const HANDLE_TO_AVATAR: Array<{ keys: string[]; url: string }> = [
  { keys: ['usr-quaker-heraldo', 'quaker', 'ancalagon'], url: '/characters/ancalagon.png' },
  { keys: ['usr-enanimus-profeta', 'enanimus'], url: '/characters/enanimus.png' },
  { keys: ['usr-denoxx-profeta', 'denoxx', 'denox'], url: '/characters/denoxx.png' },
  { keys: ['usr-longhinus-profeta', 'longhinus'], url: '/characters/longhinus.png' },
  { keys: ['usr-afol86-voz', 'afol86', 'afol', 'teddy'], url: '/characters/teddy.png' },
  { keys: ['usr-unknown-portador', 'unknown-t20', 'unknown', 'phillip', 'philippe'], url: '/characters/phillip.png' },
  { keys: ['ryuu', 'ryu'], url: '/characters/ryu.png' },
];

export function isValidCharacterAvatarPath(value?: string | null): boolean {
  if (!value || typeof value !== 'string') return false;
  return value.startsWith('/characters/') && value.endsWith('.png');
}

export function resolveCharacterAvatar(userOrIdentity?: {
  id?: string | null;
  avatar_url?: string | null;
  rsi_handle?: string | null;
  display_name?: string | null;
  discord_username?: string | null;
} | string | null): string {
  if (!userOrIdentity) return DEFAULT_CHARACTER_AVATAR;

  if (typeof userOrIdentity === 'string') {
    const clean = userOrIdentity.trim().toLowerCase();
    for (const entry of HANDLE_TO_AVATAR) {
      if (entry.keys.some((k) => clean === k || clean.includes(k))) {
        return entry.url;
      }
    }
    return DEFAULT_CHARACTER_AVATAR;
  }

  if (isValidCharacterAvatarPath(userOrIdentity.avatar_url)) {
    return userOrIdentity.avatar_url!;
  }

  const candidates = [
    userOrIdentity.id,
    userOrIdentity.rsi_handle,
    userOrIdentity.display_name,
    userOrIdentity.discord_username,
  ]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim().toLowerCase());

  for (const candidate of candidates) {
    for (const entry of HANDLE_TO_AVATAR) {
      if (entry.keys.includes(candidate)) {
        return entry.url;
      }
    }
  }

  return DEFAULT_CHARACTER_AVATAR;
}

export interface ChronicleActor {
  name: string;
  role: string;
  avatar: string;
}

interface ActorRule {
  pattern: RegExp;
  name: string;
  role: string;
  avatar: string;
}

const CHRONICLE_ACTOR_RULES: ActorRule[] = [
  {
    pattern: /\b(quaker|heraldo(?:\s+de\s+(?:la\s+flota|ancalagon))?|maestro\s+ancalagon|profeta\s+ancalagon|voz\s+del\s+drag[oó]n)\b/i,
    name: 'Quaker (Ancalagon)',
    role: 'Heraldo de Ancalagon',
    avatar: '/characters/ancalagon.png',
  },
  {
    pattern: /\benanimus\b/i,
    name: 'Enanimus',
    role: 'Profeta de la Ruina',
    avatar: '/characters/enanimus.png',
  },
  {
    pattern: /\bdenoxx?\b/i,
    name: 'Denoxx',
    role: 'Profeta de la Ruina',
    avatar: '/characters/denoxx.png',
  },
  {
    pattern: /\blonghinus\b/i,
    name: 'Longhinus',
    role: 'Profeta de la Ruina',
    avatar: '/characters/longhinus.png',
  },
  {
    pattern: /\b(afol86|afol|teddy)\b/i,
    name: 'Afol86 (Teddy)',
    role: 'Voz del Abismo',
    avatar: '/characters/teddy.png',
  },
  {
    pattern: /\b(unknown-t20|unknown|phill?ipp?e?)\b/i,
    name: 'Unknown-t20 (Phillip)',
    role: 'Portador de Ceniza',
    avatar: '/characters/phillip.png',
  },
  {
    pattern: /\bryuu?\b/i,
    name: 'Ryuu',
    role: 'Hermano del Vacío',
    avatar: '/characters/ryu.png',
  },
  {
    pattern: /\bkannabistian(?:420)?\b/i,
    name: 'Kannabistian420',
    role: 'Iniciado del Vacío',
    avatar: '/characters/sectario.png',
  },
  {
    pattern: /\bpachinko\b/i,
    name: 'Pachinko',
    role: 'Iniciado del Vacío',
    avatar: '/characters/sectario.png',
  },
  {
    pattern: /\bgamerkun\b/i,
    name: 'GamerKun',
    role: 'Iniciado del Vacío',
    avatar: '/characters/sectario.png',
  },
];

function collectChronicleText(chronicle: {
  title?: string;
  subtitle?: string;
  blocks?: any[];
}): string {
  const parts: string[] = [];
  if (chronicle.title) parts.push(chronicle.title);
  if (chronicle.subtitle) parts.push(chronicle.subtitle);
  if (Array.isArray(chronicle.blocks)) {
    for (const block of chronicle.blocks) {
      if (!block || typeof block !== 'object') continue;
      if (typeof block.title === 'string') parts.push(block.title);
      if (typeof block.text === 'string') parts.push(block.text.replace(/<[^>]+>/g, ' '));
      if (Array.isArray(block.items)) {
        for (const item of block.items) {
          if (item?.title) parts.push(String(item.title));
          if (item?.text) parts.push(String(item.text));
        }
      }
    }
  }
  return parts.join(' ');
}

export function normalizeChronicleActors(rawActors: any): ChronicleActor[] {
  if (!Array.isArray(rawActors)) return [];
  const seen = new Set<string>();
  const result: ChronicleActor[] = [];

  for (const item of rawActors) {
    if (!item) continue;
    const name = typeof item === 'string' ? item.trim() : String(item.name || '').trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const role =
      typeof item === 'object' && item.role
        ? String(item.role).trim()
        : 'Hermano del Vacío';
    const avatar =
      typeof item === 'object' && isValidCharacterAvatarPath(item.avatar)
        ? String(item.avatar)
        : resolveCharacterAvatar(name);

    result.push({ name, role, avatar });
  }

  return result;
}

export function resolveChronicleActors(chronicle: {
  title?: string;
  subtitle?: string;
  blocks?: any[];
  actors?: any;
}): ChronicleActor[] {
  const explicit = normalizeChronicleActors(chronicle.actors);
  if (explicit.length > 0) return explicit;

  const fullText = collectChronicleText(chronicle);
  const detected: ChronicleActor[] = [];
  const seenNames = new Set<string>();

  for (const rule of CHRONICLE_ACTOR_RULES) {
    if (rule.pattern.test(fullText) && !seenNames.has(rule.name)) {
      seenNames.add(rule.name);
      detected.push({
        name: rule.name,
        role: rule.role,
        avatar: rule.avatar,
      });
    }
  }

  if (detected.length === 0) {
    detected.push({
      name: 'La Hermandad',
      role: 'Concilio del Vacío',
      avatar: DEFAULT_CHARACTER_AVATAR,
    });
  }

  return detected;
}

export interface UserChronicleParticipation {
  id: number;
  title: string;
  subtitle: string;
  date: string;
  classification: string;
  role_in_chronicle: string;
}

const IDENTITY_ALIAS_GROUPS: readonly string[][] = [
  ['usr-quaker-heraldo', 'quaker', 'ancalagon'],
  ['usr-enanimus-profeta', 'enanimus'],
  ['usr-denoxx-profeta', 'denoxx', 'denox'],
  ['usr-longhinus-profeta', 'longhinus'],
  ['usr-afol86-voz', 'afol86', 'afol', 'teddy'],
  ['usr-unknown-portador', 'unknown-t20', 'unknown', 'phillip', 'philippe'],
  ['usr-kannabistian-iniciado', 'kannabistian420', 'kannabistian'],
  ['ryuu', 'ryu'],
];

function collectIdentityTokens(user: {
  id?: string | null;
  display_name?: string | null;
  rsi_handle?: string | null;
  discord_username?: string | null;
}): Set<string> {
  const tokens = new Set<string>();
  const raw = [user.id, user.display_name, user.rsi_handle, user.discord_username]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim().toLowerCase());

  for (const val of raw) {
    tokens.add(val);
    for (const group of IDENTITY_ALIAS_GROUPS) {
      if (group.includes(val)) {
        for (const alias of group) tokens.add(alias);
      }
    }
  }
  return tokens;
}

function actorMatchesUser(actorName: string, userTokens: Set<string>): boolean {
  const clean = actorName.trim().toLowerCase();
  if (!clean) return false;
  if (userTokens.has(clean)) return true;

  // Extraer partes si viene como "Afol86 (Teddy)" o "Quaker (Ancalagon)"
  const parts = clean
    .split(/[\s(),/]+/)
    .map((p) => p.trim())
    .filter((p) => p.length >= 3);

  for (const p of parts) {
    if (userTokens.has(p)) return true;
  }
  return false;
}

export function findChroniclesForUser(
  user: {
    id?: string | null;
    display_name?: string | null;
    rsi_handle?: string | null;
    discord_username?: string | null;
  },
  chronicles: any[]
): UserChronicleParticipation[] {
  if (!Array.isArray(chronicles) || chronicles.length === 0) return [];
  const userTokens = collectIdentityTokens(user);
  const matched: UserChronicleParticipation[] = [];

  for (const c of chronicles) {
    if (!c || typeof c !== 'object') continue;
    const actors = resolveChronicleActors(c);
    const hit = actors.find((a) => actorMatchesUser(a.name, userTokens));
    if (hit) {
      matched.push({
        id: Number(c.id),
        title: String(c.title || ''),
        subtitle: String(c.subtitle || ''),
        date: String(c.date || 'Ciclo 2956'),
        classification: String(c.classification || 'Crónica Sagrada'),
        role_in_chronicle: hit.role || 'Hermano del Vacío',
      });
    }
  }

  return matched.sort((a, b) => b.id - a.id);
}
