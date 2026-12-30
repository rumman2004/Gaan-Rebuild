/**
 * Settings Screen — full port of SOURCE src/views/SettingsView.tsx.
 *
 * Layout on mobile:
 *  - A horizontal ScrollView of category tabs at the top (phone) or a
 *    vertical left rail inside a two-column layout (tablet ≥768).
 *  - A search bar above the tab rail filters every category's rows live.
 *  - Below: the active category's rows in cards.
 *
 * All 9 categories are implemented without stubs:
 *  account · playback · ai · sound · lyrics · display · library · data · about
 */
import React, { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch as RNSwitch,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useFloatingInsets } from "../hooks/useFloatingInsets";
import {
  Activity,
  AppWindow,
  AudioLines,
  BarChart3,
  Check,
  ChevronDown,
  ChevronRight,
  CirclePlay,
  Clapperboard,
  CloudDownload,
  CloudUpload,
  Database,
  Download,
  Droplets,
  ExternalLink,
  FileDown,
  FileMusic,
  FileUp,
  Filter,
  FolderDown,
  FolderOpen,
  FolderPlus,
  Gauge,
  Globe,
  Image as ImageIcon,
  Infinity as InfinityIcon,
  Info,
  Languages,
  Leaf,
  Library,
  ListMusic,
  LogOut,
  Maximize2,
  MicVocal,
  Moon,
  Palette,
  PanelBottom,
  RefreshCw,
  Repeat2,
  Search,
  SlidersHorizontal,
  Sparkles,
  Speaker,
  Sun,
  Timer,
  Trash2,
  UserRound,
  Volume2,
  VolumeX,
  Wifi,
  X,
} from "lucide-react-native";
import { RADII, TOUCH_TARGET_MIN, useDynamicTheme, useTheme } from "../theme";
import {
  DOWNLOAD_QUALITY_LABEL,
  LOUDNESS_LABEL,
  STREAM_QUALITY_LABEL,
  THEME_LABELS,
  useSettings,
  EQ_BANDS,
  EQ_PRESET_LIMIT,
} from "../store/settings";
import { useSession, shownName } from "../store/session";
import { useLibrary } from "../store/library";
import { useSpotify, connectSpotifyFlow } from "../store/spotify";
import { useDiscord, GAAN_ICON_URL as DISCORD_GAAN_ICON_URL, type DiscordImageOption } from "../services/discord";
import { usePlayer } from "../store/player";
import { useUI } from "../store/ui";
import { CURRENT_APP_VERSION, DOWNLOAD_PAGE, useUpdater } from "../services/updater";
import { backupExport, backupImport } from "../services/backup";
import { backupNow, restoreNow, syncNow, syncStatus } from "../services/sync";
import { resetAllAppData } from "../services/storage";
import {
  removeAvatar,
  setDisplayName,
  setUsername as authSetUsername,
  signOut,
} from "../services/auth";
import { avatarPublicUrl } from "../utils/avatar";
import { pickAvatarFromSource, type PickedAvatarAsset } from "../utils/avatarImage";
import { SUPABASE_PROJECT_REF, SUPABASE_URL } from "../utils/config";
import { AvatarCropModal } from "../components/AvatarCropModal";
import { curateHomePicks } from "../services/aiHomeCurator";
import { getLocalLibrary, pickAndAddFolder, scanLibrary } from "../services/localLibrary";
import { wallCovers } from "../utils/collection";
import { displayNameProblem, normalizeDisplayName } from "../utils/accountValidators";
import { MATCH_LANGUAGES } from "../utils/trackMatch";
import { describeLyricsShift, LYRICS_NUDGE_STEP } from "../store/lyricsOffset";
import { setOnboardingIntent } from "../utils/onboardingIntent";
import { GuestDeleteModal } from "../components/AccountModals";
import { EQBoard } from "../components/EQBoard";
import { BrandLogo, BrandWordmark } from "../components/BrandMark";
import type { SettingsCategory } from "../store/ui";
import type { ThemeMode } from "../store/settings";
import type { MatchLanguage } from "../utils/trackMatch";

/* ------------------------------------------------------------------ types */

type Glyph = React.ComponentType<{ size?: number; color?: string }>;

/* ------------------------------------------------------------------ categories */

const CATEGORIES: {
  id: SettingsCategory;
  label: string;
  icon: Glyph;
  lede: string;
  keywords: string[];
}[] = [
  {
    id: "account",
    label: "Account",
    icon: UserRound,
    lede: "Your name, your backup and the services you've connected",
    keywords: ["profile", "name", "username", "backup", "cloud", "spotify", "discord", "rich presence", "devices", "sync", "sign out", "handoff"],
  },
  {
    id: "playback",
    label: "Playback",
    icon: CirclePlay,
    lede: "How songs start, end and follow each other",
    keywords: ["crossfade", "automix", "silence", "autoplay", "speed", "tempo", "repeat", "queue"],
  },
  {
    id: "ai",
    label: "AI & Suggestions",
    icon: Sparkles,
    lede: "Choose how recommendations and queue shuffle behave",
    keywords: ["recommendations", "shuffle", "home picks"],
  },
  {
    id: "sound",
    label: "Sound",
    icon: AudioLines,
    lede: "Quality, loudness, where it plays and how it's shaped",
    keywords: ["streaming", "quality", "lossless", "loudness", "leveling", "volume", "output", "speaker", "bluetooth", "equalizer", "eq"],
  },
  {
    id: "lyrics",
    label: "Lyrics",
    icon: MicVocal,
    lede: "How lyrics follow the song",
    keywords: ["synced", "blur", "romanized", "timing", "offset", "delay"],
  },
  {
    id: "display",
    label: "Appearance",
    icon: Palette,
    lede: "Theme, motion, glass and how covers show",
    keywords: ["theme", "dark", "light", "olive", "pookie", "dynamic", "blur", "glass", "animation", "artwork", "cover", "volume bar"],
  },
  {
    id: "library",
    label: "Library",
    icon: Library,
    lede: "Your music folders and downloads",
    keywords: ["folder", "local", "scan", "rescan", "filter", "download", "export"],
  },
  {
    id: "data",
    label: "Your data",
    icon: Database,
    lede: "Your listening, your backups and a fresh start",
    keywords: ["replay", "wrapped", "export", "import", "backup", "reset", "clear", "delete"],
  },
  {
    id: "about",
    label: "About",
    icon: Info,
    lede: "The version you're running and where GAAN lives",
    keywords: ["version", "update", "release", "github", "website", "license"],
  },
];

/* ------------------------------------------------------------------ primitives */

function Divider() {
  const theme = useTheme();
  return <View style={[s.divider, { backgroundColor: theme.hairlineColor }]} />;
}

function GroupHeader({ title, badge }: { title?: string; badge?: React.ReactNode }) {
  const theme = useTheme();
  if (!title && !badge) return null;
  return (
    <View style={s.groupHeaderRow}>
      {title ? <Text style={[s.groupHeader, { color: theme.inkDim }]}>{title}</Text> : <View />}
      {badge}
    </View>
  );
}

function RowNote({ children }: { children?: React.ReactNode }) {
  const theme = useTheme();
  if (!children) return null;
  return <Text style={[s.rowNote, { color: theme.inkDim }]}>{children}</Text>;
}

function SettingRow({
  icon: Icon,
  title,
  note,
  noteLines = 2,
  onPress,
  right,
  danger,
  disabled,
}: {
  icon: Glyph;
  title: string;
  note?: string;
  noteLines?: number;
  onPress?: () => void;
  right?: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
}) {
  const theme = useTheme();
  const textColor = danger ? theme.destructiveRed : disabled ? theme.inkDim : theme.inkHi;
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      disabled={!onPress || disabled}
      style={({ pressed }) => [
        s.row,
        { backgroundColor: pressed && onPress ? theme.selectedTint : "transparent" },
      ]}
      accessibilityRole="button"
      accessibilityLabel={title}
      hitSlop={{ top: 2, bottom: 2 }}
    >
      <View style={[s.iconTile, { backgroundColor: danger ? `${theme.destructiveRed}1A` : theme.panel }]}>
        <Icon size={16} color={disabled ? theme.inkFaint : danger ? theme.destructiveRed : theme.inkHi} />
      </View>
      <View style={s.rowText}>
        <Text style={[s.rowTitle, { color: textColor }]} numberOfLines={1}>{title}</Text>
        {note ? <Text style={[s.rowNote, { color: theme.inkDim }]} numberOfLines={noteLines}>{note}</Text> : null}
      </View>
      {right ? <View style={s.rowRight}>{right}</View> : null}
      {onPress && !right ? <ChevronRight size={15} color={theme.inkGhost} /> : null}
    </Pressable>
  );
}

function ToggleRow({
  icon: Icon,
  title,
  note,
  value,
  onValueChange,
  disabled,
}: {
  icon: Glyph;
  title: string;
  note?: string;
  value: boolean;
  onValueChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={() => !disabled && onValueChange(!value)}
      style={s.row}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      accessibilityLabel={title}
    >
      <View style={[s.iconTile, { backgroundColor: theme.panel }]}>
        <Icon size={16} color={disabled ? theme.inkFaint : theme.inkHi} />
      </View>
      <View style={s.rowText}>
        <Text style={[s.rowTitle, { color: disabled ? theme.inkDim : theme.inkHi }]} numberOfLines={1}>{title}</Text>
        {note ? <Text style={[s.rowNote, { color: theme.inkDim }]} numberOfLines={2}>{note}</Text> : null}
      </View>
      <RNSwitch
        value={value}
        onValueChange={disabled ? undefined : onValueChange}
        disabled={disabled}
        trackColor={{ false: theme.elevated, true: theme.accent }}
        thumbColor={Platform.OS === "android" ? theme.primary : undefined}
      />
    </Pressable>
  );
}

function SliderRow({
  icon: Icon,
  title,
  note,
  value,
  min,
  max,
  step,
  valueLabel,
  onValueChange,
  disabled,
}: {
  icon: Glyph;
  title: string;
  note?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  valueLabel: string;
  onValueChange: (v: number) => void;
  disabled?: boolean;
}) {
  const theme = useTheme();
  // Simple tap +/- controls for mobile instead of a slider widget
  const decrement = () => {
    const next = Math.max(min, parseFloat((value - step).toFixed(10)));
    if (next !== value) onValueChange(next);
  };
  const increment = () => {
    const next = Math.min(max, parseFloat((value + step).toFixed(10)));
    if (next !== value) onValueChange(next);
  };
  return (
    <Pressable style={s.row} disabled accessibilityLabel={title}>
      <View style={[s.iconTile, { backgroundColor: theme.panel }]}>
        <Icon size={16} color={disabled ? theme.inkFaint : theme.inkHi} />
      </View>
      <View style={s.rowText}>
        <Text style={[s.rowTitle, { color: disabled ? theme.inkDim : theme.inkHi }]} numberOfLines={1}>{title}</Text>
        {note ? <Text style={[s.rowNote, { color: theme.inkDim }]} numberOfLines={2}>{note}</Text> : null}
      </View>
      <View style={[s.stepper, { backgroundColor: theme.panel, borderColor: theme.hairlineColor }]}>
        <Pressable onPress={decrement} disabled={disabled || value <= min} style={s.stepBtn} hitSlop={4}>
          <Text style={[s.stepLabel, { color: disabled || value <= min ? theme.inkFaint : theme.inkHi }]}>−</Text>
        </Pressable>
        <Text style={[s.stepValue, { color: theme.inkHi }]}>{valueLabel}</Text>
        <Pressable onPress={increment} disabled={disabled || value >= max} style={s.stepBtn} hitSlop={4}>
          <Text style={[s.stepLabel, { color: disabled || value >= max ? theme.inkFaint : theme.inkHi }]}>+</Text>
        </Pressable>
      </View>
    </Pressable>
  );
}

function ChoiceRow<T extends string>({
  icon: Icon,
  title,
  note,
  value,
  options,
  labels,
  onChange,
}: {
  icon: Glyph;
  title: string;
  note?: string;
  value: T;
  options: readonly T[];
  labels: Record<T, string>;
  onChange: (v: T) => void;
}) {
  const theme = useTheme();
  const ui = useUI.getState();
  const open = () => {
    ui.openContextMenu(0, 0, options.map((o) => ({
      label: labels[o],
      checked: o === value,
      action: () => onChange(o),
    })));
  };
  return (
    <Pressable onPress={open} style={s.row} accessibilityRole="combobox" accessibilityLabel={title}>
      <View style={[s.iconTile, { backgroundColor: theme.panel }]}>
        <Icon size={16} color={theme.inkHi} />
      </View>
      <View style={s.rowText}>
        <Text style={[s.rowTitle, { color: theme.inkHi }]} numberOfLines={1}>{title}</Text>
        {note ? <Text style={[s.rowNote, { color: theme.inkDim }]} numberOfLines={2}>{note}</Text> : null}
      </View>
      <View style={[s.pickChip, { backgroundColor: theme.panel, borderColor: theme.hairlineColor }]}>
        <Text style={[s.pickText, { color: theme.inkHi }]}>{labels[value]}</Text>
        <ChevronDown size={13} color={theme.inkDim} />
      </View>
    </Pressable>
  );
}

function StatusPill({ active, activeLabel = "Configured", idleLabel = "Not set" }: {
  active: boolean;
  activeLabel?: string;
  idleLabel?: string;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        s.statusPill,
        {
          backgroundColor: active ? `${theme.successGreen}1F` : theme.panel,
          borderColor: active ? `${theme.successGreen}44` : theme.hairlineColor,
        },
      ]}
    >
      <View style={[s.statusDot, { backgroundColor: active ? theme.successGreen : theme.inkFaint }]} />
      <Text style={[s.statusPillText, { color: active ? theme.inkHi : theme.inkDim }]}>
        {active ? activeLabel : idleLabel}
      </Text>
    </View>
  );
}

function Card({
  children,
  title,
  note,
  badge,
}: {
  children: React.ReactNode;
  title?: string;
  note?: string;
  badge?: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={s.cardGroup}>
      <GroupHeader title={title} badge={badge} />
      <View
        style={[
          s.card,
          {
            backgroundColor: theme.surface,
            borderColor: theme.hairlineColor,
            shadowOpacity: theme.isDark ? 0.24 : 0.05,
          },
        ]}
      >
        {React.Children.map(children, (child, i) => (
          <>
            {i > 0 && <Divider />}
            {child}
          </>
        ))}
      </View>
      {note ? <Text style={[s.cardNote, { color: theme.inkDim }]}>{note}</Text> : null}
    </View>
  );
}

/* ------------------------------------------------------------------ panes */

function IdentityCard() {
  const theme = useTheme();
  const dyn = useDynamicTheme();
  const session = useSession();
  const liked = useLibrary((s) => s.liked);
  const history = useLibrary((s) => s.history);
  const { openDialog, toast } = useUI.getState();
  const [busy, setBusy] = useState(false);

  const covers = useMemo(
    () => wallCovers([...liked, ...history].map((t) => t.thumb), 12),
    [liked, history]
  );

  const signedIn = session.mode === "account";
  const name = shownName(session) ?? (signedIn ? "Account" : session.mode === "guest" ? "Guest" : "No account");
  const avatarUrl = signedIn
    ? avatarPublicUrl(SUPABASE_URL || `https://${SUPABASE_PROJECT_REF}.supabase.co`, session.avatarPath, session.avatarUpdatedAt)
    : null;
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  const changeDisplayName = () => {
    openDialog({
      title: session.displayName ? "Change display name" : "Add a display name",
      body: "Up to 30 characters. Shown around GAAN.",
      initialValue: session.displayName ?? "",
      placeholder: "Display name",
      confirmLabel: "Save",
      onConfirm: async (value) => {
        const norm = normalizeDisplayName(value);
        if (norm === session.displayName) return;
        const prob = displayNameProblem(value);
        if (prob) { toast(prob, "error"); return; }
        setBusy(true);
        try {
          await setDisplayName(norm);
          await useSession.getState().refresh();
          toast("Display name saved", "success");
        } catch (err) {
          toast(err instanceof Error ? err.message : "Couldn't save name", "error");
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const changeUsername = () => {
    if (!signedIn) return;
    openDialog({
      title: "Change username",
      body: "Letters, numbers, _ and @. Must not already be taken.",
      initialValue: session.username ?? "",
      confirmLabel: "Rename",
      onConfirm: async (value) => {
        const next = value.trim();
        if (!next || next === session.username) return;
        setBusy(true);
        try {
          await authSetUsername(next);
          await useSession.getState().refresh();
          toast(`Username changed to ${next}`, "success");
        } catch (err) {
          toast(err instanceof Error ? err.message : "Couldn't change username", "error");
        } finally {
          setBusy(false);
        }
      },
    });
  };

  return (
    <View
      style={[
        s.idCard,
        {
          backgroundColor: theme.surface,
          borderColor: theme.hairlineColor,
          shadowOpacity: theme.isDark ? 0.24 : 0.05,
        },
      ]}
    >
      <View style={s.idBanner}>
        {covers.length > 0 ? (
          <View style={s.idWall}>
            {covers.slice(0, 6).map((url, i) => (
              <Image
                key={`${url}-${i}`}
                source={{ uri: url }}
                contentFit="cover"
                transition={0}
                style={s.idTile}
              />
            ))}
          </View>
        ) : (
          <LinearGradient
            colors={[`${dyn.accent}30`, theme.panel]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        )}
        <LinearGradient
          colors={["transparent", `${theme.surface}CC`, theme.surface]}
          locations={[0.1, 0.72, 1]}
          style={StyleSheet.absoluteFill}
        />
      </View>
      <View style={s.idBody}>
        <View style={[s.idAvatar, { backgroundColor: theme.primary, borderColor: theme.surface }]}>
          {avatarUrl && !imgFailed ? (
            <Image
              source={{ uri: avatarUrl }}
              cachePolicy="memory-disk"
              contentFit="cover"
              onError={() => setImgFailed(true)}
              style={StyleSheet.absoluteFill}
            />
          ) : (
            <Text style={[s.idAvatarLetter, { color: theme.onPrimary }]}>
              {(name[0] ?? "G").toUpperCase()}
            </Text>
          )}
        </View>
        <View style={s.idText}>
          <View style={s.idNameRow}>
            <Text style={[s.idName, { color: theme.inkHi }]} numberOfLines={1}>{name}</Text>
            <StatusPill
              active={signedIn && !syncStatus().lastError}
              activeLabel="Cloud synced"
              idleLabel={
                !signedIn ? (session.mode === "guest" ? "On-device" : "Offline") : "Sync pending"
              }
            />
          </View>
          {signedIn && session.username ? (
            <Text style={[s.idUsername, { color: theme.inkDim }]}>@{session.username}</Text>
          ) : (
            <Text style={[s.idSync, { color: theme.inkDim }]} numberOfLines={1}>
              {liked.length} liked · {history.length} played
            </Text>
          )}
        </View>
        <View style={s.idActions}>
          {session.mode ? (
            <Pressable
              onPress={changeDisplayName}
              disabled={busy}
              style={[s.idBtn, { backgroundColor: theme.panel, borderColor: theme.hairlineColor }]}
            >
              <Text style={[s.idBtnLabel, { color: theme.inkHi }]}>
                {session.displayName ? "Edit name" : "Add name"}
              </Text>
            </Pressable>
          ) : null}
          {signedIn ? (
            <Pressable
              onPress={changeUsername}
              disabled={busy}
              style={[s.idBtn, { backgroundColor: theme.panel, borderColor: theme.hairlineColor }]}
            >
              <Text style={[s.idBtnLabel, { color: theme.inkHi }]}>Username</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const MATCH_LANGUAGE_LABEL: Record<MatchLanguage | "", string> = {
  "": "Any",
  telugu: "Telugu",
  tamil: "Tamil",
  hindi: "Hindi",
  kannada: "Kannada",
  malayalam: "Malayalam",
  english: "English",
};

function AccountPane() {
  const theme = useTheme();
  const session = useSession();
  const { openDialog, toast } = useUI.getState();
  const spotifyStatus = useSpotify((st) => st.status);
  const spotifyConnecting = useSpotify((st) => st.connecting);
  const matchLanguage = useSettings((s) => s.matchLanguage);
  const setMatchLanguage = useSettings((s) => s.setMatchLanguage);
  const navigate = useUI((s) => s.navigate);
  const [busy, setBusy] = useState(false);
  const [sourcePickerOpen, setSourcePickerOpen] = useState(false);
  const [cropAsset, setCropAsset] = useState<PickedAvatarAsset | null>(null);
  const [avatarError, setAvatarError] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try { await fn(); toast(done, "success"); }
    catch (err) { toast(err instanceof Error ? err.message : "Failed", "error"); }
    finally { setBusy(false); }
  };

  const handlePickPhoto = async (source: "library" | "camera") => {
    setAvatarError(null);
    setBusy(true);
    try {
      const picked = await pickAvatarFromSource(source);
      if (picked) setCropAsset(picked);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not open photo";
      setAvatarError(msg);
      toast(msg, "error");
    } finally {
      setBusy(false);
    }
  };

  const choosePhotoSource = () => {
    setSourcePickerOpen(true);
  };

  const handleRemovePhoto = async () => {
    setAvatarError(null);
    setBusy(true);
    try {
      await removeAvatar();
      await useSession.getState().refresh();
      toast("Profile picture removed", "success");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not remove photo";
      setAvatarError(msg);
      toast(msg, "error");
    } finally {
      setBusy(false);
    }
  };

  const signedIn = session.mode === "account";

  const signOutWithConfirm = () => {
    openDialog({
      title: "Sign out of GAAN?",
      body: "Your account data is safely backed up. You can sign in again to restore it.",
      confirmLabel: "Sign out",
      cancelLabel: "Cancel",
      onConfirm: () => void run(async () => { await signOut(); }, "Signed out"),
    });
  };

  const languageOptions: (MatchLanguage | "")[] = ["", ...MATCH_LANGUAGES];

  return (
    <>
      <IdentityCard />

      <Modal
        visible={sourcePickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setSourcePickerOpen(false)}
      >
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "center", alignItems: "center", padding: 20 }}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setSourcePickerOpen(false)} />
          <View style={{ width: "100%", maxWidth: 320, borderRadius: RADII.xl, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.hairlineColor, backgroundColor: theme.panel, padding: 18, gap: 10 }}>
            <Text style={{ fontSize: 16, fontWeight: "700", color: theme.inkHi }}>Change photo</Text>
            <Text style={{ fontSize: 13, color: theme.inkDim, marginBottom: 4 }}>
              Choose a photo source (cropped to 512×512 under 2 MB).
            </Text>
            <Pressable
              onPress={() => {
                setSourcePickerOpen(false);
                void handlePickPhoto("library");
              }}
              style={[s.idBtn, { backgroundColor: theme.primary, borderColor: theme.primary, paddingVertical: 11 }]}
            >
              <Text style={[s.idBtnLabel, { color: theme.onPrimary, fontSize: 14 }]}>Photo Library</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setSourcePickerOpen(false);
                void handlePickPhoto("camera");
              }}
              style={[s.idBtn, { backgroundColor: theme.elevated, borderColor: theme.hairlineColor, paddingVertical: 11 }]}
            >
              <Text style={[s.idBtnLabel, { color: theme.inkHi, fontSize: 14 }]}>Take Photo</Text>
            </Pressable>
            <Pressable
              onPress={() => setSourcePickerOpen(false)}
              style={[s.idBtn, { backgroundColor: "transparent", borderColor: "transparent", paddingVertical: 8 }]}
            >
              <Text style={[s.idBtnLabel, { color: theme.inkDim, fontSize: 13 }]}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {cropAsset && (
        <AvatarCropModal
          asset={cropAsset}
          onClose={() => setCropAsset(null)}
          onSaved={() => {
            setAvatarError(null);
            void useSession.getState().refresh();
            toast("Profile picture updated", "success");
          }}
        />
      )}

      {signedIn && (
        <Card title="Profile picture">
          <SettingRow
            icon={ImageIcon}
            title="Change photo"
            note={avatarError ?? "Choose from gallery or take a photo (512×512 JPEG/WebP under 2 MB)"}
            onPress={busy ? undefined : choosePhotoSource}
          />
          {session.avatarPath && (
            <SettingRow
              icon={Trash2}
              title="Remove photo"
              note="Revert to your account initial across Settings, Home, and Rooms"
              danger
              onPress={busy ? undefined : () => void handleRemovePhoto()}
            />
          )}
        </Card>
      )}

      {signedIn ? (
        <Card title="Backup">
          <SettingRow
            icon={RefreshCw}
            title="Sync now"
            note={syncStatus().lastError ?? "Merge changes with your account right away"}
            onPress={busy ? undefined : () => void run(() => syncNow(), "Synced with cloud")}
          />
          <SettingRow
            icon={CloudUpload}
            title="Back up now"
            note="Changes upload within seconds automatically"
            onPress={busy ? undefined : () => void run(() => backupNow(), "Backup complete")}
          />
          <SettingRow
            icon={CloudDownload}
            title="Restore from cloud"
            note="Replaces this device's copy with the cloud's"
            onPress={busy ? undefined : () => void run(() => restoreNow(), "Restored from cloud")}
          />
        </Card>
      ) : (
        <Card title="Backup">
          <SettingRow
            icon={CloudUpload}
            title="Back up your library"
            note="Create an account to keep your library safe"
            onPress={() => useUI.getState().openAccountModal("signup")}
          />
        </Card>
      )}

      <Card
        title="Connected services"
        note="Connecting signs in to Spotify. GAAN keeps that session encrypted on this device and never uploads it. Songs are found on YouTube Music to play."
      >
        <SettingRow
          icon={AudioLines}
          title="Spotify"
          note={
            spotifyStatus.connected
              ? spotifyStatus.problem ?? (spotifyStatus.name ? `Connected as ${spotifyStatus.name}` : "Connected")
              : spotifyConnecting
              ? "Connecting…"
              : "Your playlists and Liked Songs, in your library"
          }
          onPress={spotifyStatus.connected ? undefined : () => void connectSpotifyFlow()}
        />
        <ChoiceRow
          icon={Languages}
          title="Song versions"
          note="When a song has versions in several languages, imports pick this one"
          value={matchLanguage as MatchLanguage | ""}
          options={languageOptions}
          labels={MATCH_LANGUAGE_LABEL}
          onChange={(l) => setMatchLanguage(l as MatchLanguage)}
        />
      </Card>

      <DiscordRichPresenceCard />

      {signedIn && (
        <Card title="Session">
          <SettingRow
            icon={LogOut}
            title="Sign out"
            note="Your library stays backed up"
            danger
            onPress={signOutWithConfirm}
          />
        </Card>
      )}
    </>
  );
}

const DISCORD_IMAGE_ORDER: readonly DiscordImageOption[] = ["song_art", "gaan_logo", "custom_url", "none"];
const DISCORD_IMAGE_LABEL: Record<DiscordImageOption, string> = {
  song_art: "Album artwork",
  gaan_logo: "Gaan logo",
  custom_url: "Custom URL",
  none: "None",
};

function DiscordRichPresenceCard() {
  const theme = useTheme();
  const { config, accountConnected, gatewayConnected, connecting, profile, lastError, updateConfig, connect, disconnect, refresh } =
    useDiscord();
  const track = usePlayer((st) => (st.index >= 0 ? st.queue[st.index] : undefined));
  const playing = usePlayer((st) => st.playing);

  const accountTitle = accountConnected
    ? profile?.displayName || (profile?.username ? `@${profile.username}` : "Discord account connected")
    : "Connect Discord account";
  const accountNote = accountConnected
    ? gatewayConnected
      ? "Discord Gateway active — live listening status enabled"
      : lastError || "Reconnecting to Discord Gateway…"
    : connecting
      ? "Finish signing in inside the Discord window"
      : "Show what you're listening to on Discord with GAAN branding";

  const previewLargeUrl =
    config.largeImageType === "none"
      ? ""
      : config.largeImageType === "gaan_logo"
        ? DISCORD_GAAN_ICON_URL
        : config.largeImageType === "custom_url"
          ? config.largeImageCustomUrl.trim() || DISCORD_GAAN_ICON_URL
          : track?.thumb || DISCORD_GAAN_ICON_URL;
  const previewSmallUrl =
    config.smallImageType === "none"
      ? ""
      : config.smallImageType === "gaan_logo"
        ? DISCORD_GAAN_ICON_URL
        : config.smallImageType === "custom_url"
          ? config.smallImageCustomUrl.trim() || DISCORD_GAAN_ICON_URL
          : track?.thumb || DISCORD_GAAN_ICON_URL;

  return (
    <Card
      title="Discord Rich Presence"
      badge={<StatusPill active={accountConnected && gatewayConnected} activeLabel="Live" idleLabel={accountConnected ? "Offline" : "Not linked"} />}
      note="Keeps your Discord session encrypted in device secure storage and never uploads it."
    >
      <SettingRow
        icon={UserRound}
        title={accountTitle}
        note={accountNote}
        onPress={accountConnected ? undefined : () => void connect()}
        right={
          accountConnected ? (
            <View style={s.discordActionsRow}>
              <Pressable
                onPress={() => void refresh()}
                style={[s.idBtn, { backgroundColor: theme.panel, borderColor: theme.hairlineColor }]}
              >
                <Text style={[s.idBtnLabel, { color: theme.inkHi }]}>Refresh</Text>
              </Pressable>
              <Pressable
                onPress={() => void disconnect()}
                style={[s.idBtn, { backgroundColor: `${theme.destructiveRed}1A`, borderColor: `${theme.destructiveRed}44` }]}
              >
                <Text style={[s.idBtnLabel, { color: theme.destructiveRed }]}>Disconnect</Text>
              </Pressable>
            </View>
          ) : undefined
        }
      />
      <Divider />
      <ToggleRow
        icon={Sparkles}
        title="Enable Rich Presence"
        note="Update your Discord Listening status as songs play"
        value={config.enabled}
        disabled={!accountConnected}
        onValueChange={(enabled) => void updateConfig({ enabled })}
      />
      <Divider />
      <ToggleRow
        icon={CirclePlay}
        title="Show when paused"
        note="Keep Discord status visible when playback pauses"
        value={config.showWhenPaused}
        disabled={!accountConnected || !config.enabled}
        onValueChange={(showWhenPaused) => void updateConfig({ showWhenPaused })}
      />
      <Divider />
      <ChoiceRow
        icon={ImageIcon}
        title="Large image"
        note="Main artwork slot in Discord status"
        value={config.largeImageType}
        options={DISCORD_IMAGE_ORDER}
        labels={DISCORD_IMAGE_LABEL}
        onChange={(largeImageType) => void updateConfig({ largeImageType })}
      />
      {config.largeImageType === "custom_url" ? (
        <View style={s.discordCustomUrlWrap}>
          <TextInput
            value={config.largeImageCustomUrl}
            onChangeText={(largeImageCustomUrl) => void updateConfig({ largeImageCustomUrl })}
            placeholder="https://example.com/cover.png"
            placeholderTextColor={theme.inkFaint}
            autoCapitalize="none"
            autoCorrect={false}
            style={[
              s.keyInput,
              { color: theme.inkHi, backgroundColor: theme.panel, borderColor: theme.hairlineColor },
            ]}
          />
        </View>
      ) : null}
      <Divider />
      <ChoiceRow
        icon={ImageIcon}
        title="Small badge"
        note="Corner icon shown over the artwork"
        value={config.smallImageType}
        options={DISCORD_IMAGE_ORDER}
        labels={DISCORD_IMAGE_LABEL}
        onChange={(smallImageType) => void updateConfig({ smallImageType })}
      />
      <Divider />
      <ToggleRow
        icon={ExternalLink}
        title='Show "Go to Gaan" button'
        note="Adds a link to gaan.website on your Discord card"
        value={config.button2Enabled}
        disabled={!accountConnected || !config.enabled}
        onValueChange={(button2Enabled) => void updateConfig({ button2Enabled })}
      />
      <Divider />
      <View style={s.discordPreviewCard}>
        <Text style={[s.discordPreviewHeader, { color: theme.inkDim }]}>Listening to Gaan · Preview</Text>
        <View style={s.discordPreviewBody}>
          <View style={s.discordPreviewArtWrap}>
            {previewLargeUrl ? (
              <Image source={{ uri: previewLargeUrl }} style={[s.discordPreviewArt, { backgroundColor: theme.panel }]} contentFit="cover" />
            ) : (
              <View style={[s.discordPreviewArt, { backgroundColor: theme.panel }]}>
                <Text style={[s.rowTitle, { color: theme.inkHi }]}>G</Text>
              </View>
            )}
            {previewSmallUrl ? (
              <Image
                source={{ uri: previewSmallUrl }}
                style={[s.discordPreviewBadge, { borderColor: theme.surface, backgroundColor: theme.surface }]}
                contentFit="cover"
              />
            ) : null}
          </View>
          <View style={s.rowText}>
            <Text style={[s.rowTitle, { color: theme.inkHi }]} numberOfLines={1}>
              {track?.title || "Yellow"}
            </Text>
            <Text style={[s.rowNote, { color: theme.inkDim }]} numberOfLines={1}>
              {(track?.artist || "Coldplay") + (track && !playing ? " (Paused)" : "")}
            </Text>
            <Text style={[s.rowNote, { color: theme.inkFaint }]} numberOfLines={1}>
              {track?.album || "on Gaan"}
            </Text>
          </View>
        </View>
      </View>
    </Card>
  );
}

function PlaybackPane() {
  const s = useSettings();
  const fade =
    s.crossfadeSeconds === 0 ? (s.smartFade ? "Auto" : "Off") : `${s.crossfadeSeconds}s`;
  const speed = `${s.playbackSpeed.toFixed(2).replace(/\.00$/, "").replace(/(\.\d)0$/, "$1")}x`;

  return (
    <>
      <Card title="Transitions">
        <SliderRow
          icon={Activity}
          title="Crossfade"
          note="Blend the end of one track into the next"
          value={s.crossfadeSeconds}
          min={0}
          max={12}
          step={1}
          valueLabel={fade}
          onValueChange={s.setCrossfadeSeconds}
        />
        <ToggleRow
          icon={Sparkles}
          title="Automix"
          note="Blends where the music really ends and lines up beats when tempos match"
          value={s.smartFade}
          onValueChange={s.setSmartFade}
        />
        <ToggleRow
          icon={VolumeX}
          title="Skip silence"
          note="Skip silence at the start and end of songs"
          value={s.skipSilence}
          onValueChange={s.setSkipSilence}
        />
      </Card>
      <Card title="Suggestions">
        <ToggleRow
          icon={InfinityIcon}
          title="Autoplay"
          note="When your songs run out, keep playing music like them"
          value={s.autoplay}
          onValueChange={s.setAutoplay}
        />
        <ToggleRow
          icon={Repeat2}
          title="Don't repeat suggestions"
          note="Keep recently played tracks out of the home feed"
          value={s.dontRepeatSuggestions}
          onValueChange={s.setDontRepeatSuggestions}
        />
      </Card>
      <Card title="Speed">
        <SliderRow
          icon={Gauge}
          title="Playback speed"
          note="Pitch-preserving tempo for everything you play"
          value={s.playbackSpeed}
          min={0.5}
          max={2}
          step={0.05}
          valueLabel={speed}
          onValueChange={s.setPlaybackSpeed}
        />
      </Card>
    </>
  );
}

function AIPane() {
  const theme = useTheme();
  const aiSmartShuffle   = useSettings((s) => s.aiSmartShuffle);
  const aiHomeRecs       = useSettings((s) => s.aiHomeRecs);
  const st = useSettings.getState();

  return (
    <>
      <Card title="Smart Recommendations & Home AI">
        <ToggleRow
          icon={Sparkles}
          title="AI Home Recommendations"
          note="Use GAAN's managed AI pool to curate Home recommendations when available"
          value={aiHomeRecs}
          onValueChange={(v) => {
            st.setAiHomeRecs(v);
            if (v) void curateHomePicks(null, { force: true });
          }}
        />
        <ToggleRow
          icon={Sparkles}
          title="AI Enhanced Queue & Shuffle"
          note="Use the managed AI pool to arrange songs when available"
          value={aiSmartShuffle}
          onValueChange={st.setAiSmartShuffle}
        />
        <Text style={{ color: theme.inkDim, fontSize: 12, paddingHorizontal: 16, paddingBottom: 16 }}>
          The shared AI service is not available in this build. Local recommendation and queue fallbacks continue to work.
        </Text>
      </Card>
    </>
  );
}

function SoundPane() {
  const s = useSettings();
  const { setOutputPickerOpen } = useUI.getState();

  return (
    <>
      <Card title="Streaming">
        <ChoiceRow
          icon={Wifi}
          title="Streaming quality"
          note="The highest quality GAAN streams"
          value={s.streamingQuality}
          options={["low", "medium", "high", "lossless"]}
          labels={STREAM_QUALITY_LABEL}
          onChange={s.setStreamingQuality}
        />
      </Card>
      <Card title="Loudness">
        <ChoiceRow
          icon={Volume2}
          title="Volume leveling"
          note="Bring every song to a similar loudness"
          value={s.loudnessLevel}
          options={["off", "quiet", "normal", "loud"]}
          labels={LOUDNESS_LABEL}
          onChange={s.setLoudnessLevel}
        />
      </Card>
      <Card title="Output">
        <SettingRow
          icon={Speaker}
          title="Output device"
          note="Tap to switch audio output route"
          onPress={() => setOutputPickerOpen(true)}
        />
      </Card>
      <Card title="Equalizer">
        <EQBoard />
      </Card>
    </>
  );
}

function LyricsPane() {
  const s = useSettings();
  const off = !s.syncedLyrics;
  const shift = describeLyricsShift(s.lyricsOffset);

  return (
    <Card note={off ? "Blur, romanized lyrics and timing work while synced lyrics are on." : undefined}>
      <ToggleRow
        icon={ListMusic}
        title="Synced lyrics"
        note="Highlight the current line and auto-scroll"
        value={s.syncedLyrics}
        onValueChange={s.setSyncedLyrics}
      />
      <ToggleRow
        icon={Droplets}
        title="Blur unfocused lyrics"
        note="Keep the spotlight on the current line"
        value={s.blurUnfocusedLyrics}
        onValueChange={s.setBlurUnfocusedLyrics}
        disabled={off}
      />
      <ToggleRow
        icon={Languages}
        title="Romanized lyrics"
        note="Show a Latin-letters reading under lyrics in other scripts"
        value={s.romanizeLyrics}
        onValueChange={s.setRomanizeLyrics}
        disabled={off}
      />
      <SliderRow
        icon={Timer}
        title="Lyrics timing"
        note="Adjust if lyrics lag behind your headphones. [ and ] adjust one song while lyrics are open"
        value={s.lyricsOffset}
        min={-3}
        max={3}
        step={LYRICS_NUDGE_STEP}
        valueLabel={shift}
        onValueChange={s.setLyricsOffset}
        disabled={off}
      />
    </Card>
  );
}

const THEME_OPTIONS: { id: ThemeMode; label: string; note: string; bg: string; accent: string }[] = [
  { id: "system", label: THEME_LABELS.system, note: "Match OS appearance",         bg: "#18181B", accent: "#F2F2F7" },
  { id: "dark",   label: THEME_LABELS.dark,   note: "Deep obsidian dark",          bg: "#09090B", accent: "#FFFFFF" },
  { id: "light",  label: THEME_LABELS.light,  note: "Clean neutral light",         bg: "#FFFFFF", accent: "#18181B" },
  { id: "olive",  label: THEME_LABELS.olive,  note: "Olive green & beige cream",   bg: "#161F17", accent: "#FFF3D5" },
  { id: "pookie", label: THEME_LABELS.pookie, note: "Grapefruit, vanilla & rose",  bg: "#210A11", accent: "#DA6C81" },
];

function DisplayPane() {
  const settings = useSettings();
  const theme = useTheme();

  return (
    <>
      <Card title="Theme">
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.themeStrip}
        >
          {THEME_OPTIONS.map((t) => {
            const active = settings.theme === t.id;
            return (
              <Pressable
                key={t.id}
                onPress={() => settings.setTheme(t.id)}
                style={[
                  s.themeChip,
                  {
                    backgroundColor: active ? theme.primary : theme.panel,
                    borderColor: active ? theme.primary : theme.hairlineColor,
                  },
                ]}
              >
                <View style={[s.themeSwatch, { backgroundColor: t.bg, borderColor: theme.hairlineStrongColor }]}>
                  <View style={[s.themeSwatchDot, { backgroundColor: t.accent }]} />
                </View>
                <Text style={[s.themeChipLabel, { color: active ? theme.onPrimary : theme.inkHi }]}>
                  {t.label}
                </Text>
                {active ? <Check size={12} color={theme.onPrimary} /> : null}
              </Pressable>
            );
          })}
        </ScrollView>
        <ChoiceRow
          icon={Palette}
          title="Appearance"
          note="Select the visual theme and colour scheme"
          value={settings.theme}
          options={["system", "dark", "light", "olive", "pookie"]}
          labels={{ system: THEME_LABELS.system, dark: THEME_LABELS.dark, light: THEME_LABELS.light, olive: THEME_LABELS.olive, pookie: THEME_LABELS.pookie }}
          onChange={settings.setTheme}
        />
        <ToggleRow
          icon={Sparkles}
          title="Dynamic cover theme"
          note="Subtly tint accents and background wash from the current song cover"
          value={settings.dynamicTheme}
          onValueChange={settings.setDynamicTheme}
        />
        <ChoiceRow
          icon={Palette}
          title="Cover tint intensity"
          note={settings.dynamicTheme ? "How noticeable the album-art tint feels" : "Turn on Dynamic cover theme to customize"}
          value={settings.dynamicThemeIntensity}
          options={["low", "medium"]}
          labels={{ low: "Subtle", medium: "Rich" }}
          onChange={settings.setDynamicThemeIntensity}
        />
      </Card>
      <Card title="Motion and glass">
        <ToggleRow
          icon={AppWindow}
          title="Reduce animation"
          note="Cut crossfades and motion through the app"
          value={settings.reduceAnimation}
          onValueChange={settings.setReduceAnimation}
        />
        <ToggleRow
          icon={Droplets}
          title="Reduce dynamic blur"
          note="Fill glass surfaces solid instead of blurring"
          value={settings.reduceDynamicBlur}
          onValueChange={settings.setReduceDynamicBlur}
        />
        <ToggleRow
          icon={Sparkles}
          title="Liquid glass"
          note={settings.reduceDynamicBlur ? "Off while dynamic blur is reduced" : "Refractive glass on the floating chrome"}
          value={settings.liquidGlass}
          onValueChange={settings.setLiquidGlass}
          disabled={settings.reduceDynamicBlur}
        />
      </Card>
      <Card title="Now playing">
        <ToggleRow
          icon={Maximize2}
          title="Full-screen cover art"
          note="Let the artwork bleed behind the status area"
          value={settings.fullBleedArtwork}
          onValueChange={settings.setFullBleedArtwork}
        />
        <ToggleRow
          icon={Clapperboard}
          title="Animated cover art"
          note="Play canvas clips in place of the still cover"
          value={settings.animatedCanvas}
          onValueChange={settings.setAnimatedCanvas}
        />
        <ToggleRow
          icon={ImageIcon}
          title="Legacy mesh gradient"
          note="Use the older drifting-blob player backdrop"
          value={settings.legacyMeshGradient}
          onValueChange={settings.setLegacyMeshGradient}
        />
      </Card>
      <Card title="Player bar">
        <ToggleRow
          icon={SlidersHorizontal}
          title="Hide volume bar"
          note="Keep the player bar free of the volume slider"
          value={settings.hideVolumeBar}
          onValueChange={settings.setHideVolumeBar}
        />
      </Card>
    </>
  );
}

function LibraryPane() {
  const s = useSettings();
  const toast = useUI((st) => st.toast);
  const navigate = useUI((st) => st.navigate);
  const [folderSummary, setFolderSummary] = useState<string | null>(null);

  const refreshFolderSummary = useCallback(async () => {
    const lib = await getLocalLibrary();
    const n = lib?.folders?.length ?? 0;
    setFolderSummary(n === 0 ? "No folders imported yet" : `${n} folder${n === 1 ? "" : "s"} imported`);
  }, []);

  React.useEffect(() => { void refreshFolderSummary(); }, [refreshFolderSummary]);

  const addFolder = async () => {
    try {
      const res = await pickAndAddFolder();
      if (!res || !res.added.length) {
        toast("That folder is already in your library", "info");
        return;
      }
      toast("Importing folder…", "info");
      await scanLibrary(s.filterNonMusicAudio);
      await refreshFolderSummary();
      toast("Local library scanned", "success");
    } catch {
      toast("Couldn't import that folder", "error");
    }
  };

  const rescan = async () => {
    const lib = await getLocalLibrary();
    if (!lib?.folders?.length) { toast("Import a local folder first", "info"); return; }
    toast("Rescanning local library…", "info");
    try {
      await scanLibrary(s.filterNonMusicAudio);
      toast("Local library updated", "success");
    } catch {
      toast("Rescan failed", "error");
    }
  };

  return (
    <>
      <Card title="Local music">
        <SettingRow
          icon={FolderOpen}
          title="Local music folders"
          note={folderSummary ?? "Your imported collections"}
          onPress={() => navigate({ name: "local" })}
        />
        <SettingRow
          icon={FolderPlus}
          title="Add a folder"
          note="Import music folders"
          onPress={() => void addFolder()}
        />
        <SettingRow
          icon={RefreshCw}
          title="Rescan library"
          note="Re-read tags and artwork from every imported folder"
          onPress={() => void rescan()}
        />
        <ToggleRow
          icon={Filter}
          title="Filter non-music audio"
          note="Hide clips, recordings and voice notes (applies on rescan)"
          value={s.filterNonMusicAudio}
          onValueChange={(v) => { s.setFilterNonMusicAudio(v); void rescan(); }}
        />
      </Card>
      <Card title="Downloads">
        <ChoiceRow
          icon={Download}
          title="Download quality"
          note="What a saved track costs on disk"
          value={s.downloadQuality}
          options={["standard", "high", "lossless"]}
          labels={DOWNLOAD_QUALITY_LABEL}
          onChange={s.setDownloadQuality}
        />
        <ToggleRow
          icon={FileMusic}
          title="Export compatible downloads"
          note="Also save into your Music library so other players can use the files"
          value={s.exportDownloads}
          onValueChange={s.setExportDownloads}
        />
      </Card>
    </>
  );
}

function DataPane() {
  const toast = useUI((st) => st.toast);
  const openDialog = useUI((st) => st.openDialog);
  const navigate = useUI((st) => st.navigate);
  const session = useSession();
  const [guestDeleteOpen, setGuestDeleteOpen] = useState(false);

  const exportData = async () => {
    try {
      const res = await backupExport();
      if (res?.path) toast("Backup exported", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Export failed", "error");
    }
  };

  const importData = async () => {
    try {
      const res = await backupImport();
      if (res?.restored) {
        toast(`Backup restored${typeof res.months === "number" && res.months > 0 ? ` (${res.months} months of history)` : ""}. Restarting…`, "success");
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Import failed", "error");
    }
  };

  const doReset = async () => {
    try {
      await resetAllAppData();
      toast("App data cleared. Restart GAAN.", "success");
    } catch {
      toast("Couldn't reset app data", "error");
    }
  };

  const reset = () => {
    if (session.mode === "guest") { setGuestDeleteOpen(true); return; }
    openDialog({
      title: "Reset local data?",
      body: "Your local GAAN data will be removed from this device. Your account and cloud backup won't be deleted. Downloaded audio files are not touched.",
      confirmLabel: "Reset local data",
      danger: true,
      onConfirm: () => void doReset(),
    });
  };

  const toOnboarding = async (intent: "signin" | "signup") => {
    setGuestDeleteOpen(false);
    setOnboardingIntent(intent);
    await useSession.getState().refresh();
  };

  return (
    <>
      <Card title="Listening">
        <SettingRow
          icon={BarChart3}
          title="Replay"
          note="Your listening wrapped over time"
          onPress={() => navigate({ name: "replay" })}
        />
      </Card>
      <Card title="Backups">
        <SettingRow
          icon={FileUp}
          title="Export data"
          note="Write a backup of your library and history"
          onPress={() => void exportData()}
        />
        <SettingRow
          icon={FileDown}
          title="Import data"
          note="Restore a backup, replacing what's here"
          onPress={() =>
            openDialog({
              title: "Import a backup?",
              body: "Your current library, playlists and history will be replaced by the backup's.",
              confirmLabel: "Choose file",
              danger: true,
              onConfirm: () => void importData(),
            })
          }
        />
      </Card>
      <Card title="Start over">
        <SettingRow
          icon={Trash2}
          title="Reset app data"
          note="Erase library, playlists, history and settings on this device"
          danger
          onPress={reset}
        />
      </Card>

      <GuestDeleteModal
        visible={guestDeleteOpen}
        onClose={() => setGuestDeleteOpen(false)}
        onSignIn={() => void toOnboarding("signin")}
        onCreateAccount={() => void toOnboarding("signup")}
        onDeleteAnyway={() => { setGuestDeleteOpen(false); void doReset(); }}
      />
    </>
  );
}

function AboutPane() {
  const theme = useTheme();
  const u = useUpdater();
  const checkForUpdates = u.checkForUpdates;

  const statusText =
    u.status === "checking" ? "Checking for updates…"
    : u.status === "current" ? `GAAN is up to date (v${u.update?.currentVersion ?? CURRENT_APP_VERSION})`
    : u.status === "available" ? `Version ${u.update?.latestVersion} is available`
    : u.status === "error" ? `Couldn't check for updates${u.error ? `: ${u.error}` : ""}`
    : `Version ${u.update?.currentVersion ?? CURRENT_APP_VERSION}`;

  return (
    <>
      <View style={[s.aboutBlock, { backgroundColor: theme.surface, borderColor: theme.hairlineColor }]}>
        <BrandLogo size={52} />
        <BrandWordmark height={22} />
        <Text style={[s.aboutVersion, { color: theme.inkHi }]}>Version {u.update?.currentVersion ?? CURRENT_APP_VERSION}</Text>
        <Text style={[s.aboutLicense, { color: theme.inkDim }]}>Free and open source under GPL-3.0</Text>
      </View>

      <Card title="Updates">
        <SettingRow
          icon={RefreshCw}
          title={statusText}
          note={u.status === "available" ? "The update prompt is ready" : "Check the latest stable release"}
          onPress={() => void checkForUpdates(true)}
        />
      </Card>

      <Card title="Links">
        <SettingRow
          icon={Globe}
          title="GAAN website"
          note="gaan.website: downloads, news and help"
          onPress={() => void Linking.openURL("https://gaan.website")}
          right={<ExternalLink size={15} color={theme.inkDim} />}
        />
        <SettingRow
          icon={Globe}
          title="GitHub Releases"
          note="Download the latest build"
          onPress={() => void Linking.openURL(DOWNLOAD_PAGE)}
          right={<ExternalLink size={15} color={theme.inkDim} />}
        />
      </Card>
    </>
  );
}

const PANES: Record<SettingsCategory, () => React.ReactNode> = {
  account:  () => <AccountPane />,
  playback: () => <PlaybackPane />,
  ai:       () => <AIPane />,
  sound:    () => <SoundPane />,
  lyrics:   () => <LyricsPane />,
  display:  () => <DisplayPane />,
  library:  () => <LibraryPane />,
  data:     () => <DataPane />,
  about:    () => <AboutPane />,
};

/* ------------------------------------------------------------------ main */

export function SettingsScreen() {
  const theme = useTheme();
  const { contentBottomPadding } = useFloatingInsets();
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;
  const activeCategory = useUI((s) => s.settingsCategory);
  const closeSettings  = useUI((s) => s.closeSettings);
  const openSettings   = useUI((s) => s.openSettings);

  const [filter, setFilter] = useState("");
  const q = filter.trim().toLowerCase();

  const catTabsRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const tabOffsetsRef = useRef<Partial<Record<SettingsCategory, number>>>({});

  const setCategory = useCallback(
    (id: SettingsCategory) => {
      openSettings(id);
      setFilter("");
      Keyboard.dismiss();
    },
    [openSettings]
  );

  useEffect(() => {
    if (isTablet || q) return;
    const x = tabOffsetsRef.current[activeCategory];
    if (typeof x === "number") {
      catTabsRef.current?.scrollTo({ x: Math.max(0, x - 16), animated: true });
    }
  }, [activeCategory, isTablet, q]);

  const activeCat = CATEGORIES.find((c) => c.id === activeCategory) ?? CATEGORIES[0];

  /* search: match category title, lede, and deep settings keywords */
  const searchResults = useMemo(() => {
    if (!q) return null;
    return CATEGORIES.filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        c.lede.toLowerCase().includes(q) ||
        c.keywords.some((kw) => kw.includes(q))
    );
  }, [q]);

  const CategoryNav = (
    <ScrollView
      ref={catTabsRef}
      horizontal={!isTablet}
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
      style={isTablet ? s.tabRailVertical : s.tabRailHorizontal}
      contentContainerStyle={isTablet ? s.tabRailVerticalContent : s.tabRailHorizontalContent}
    >
      {CATEGORIES.map((c) => {
        const active = !q && c.id === activeCategory;
        return (
          <Pressable
            key={c.id}
            onLayout={(e) => {
              tabOffsetsRef.current[c.id] = e.nativeEvent.layout.x;
            }}
            onPress={() => setCategory(c.id)}
            style={[
              isTablet ? s.tabItemVertical : s.tabItemHorizontal,
              isTablet
                ? active && { backgroundColor: theme.selectedTint }
                : {
                    backgroundColor: active ? theme.primary : theme.surface,
                    borderColor: active ? theme.primary : theme.hairlineColor,
                  },
            ]}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={c.label}
          >
            <c.icon
              size={15}
              color={isTablet ? (active ? theme.inkHi : theme.inkDim) : active ? theme.onPrimary : theme.inkDim}
            />
            <Text
              numberOfLines={1}
              style={[
                isTablet ? s.tabLabel : s.tabPillLabel,
                {
                  color: isTablet
                    ? active
                      ? theme.inkHi
                      : theme.inkDim
                    : active
                    ? theme.onPrimary
                    : theme.inkHi,
                },
              ]}
            >
              {c.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );

  const content = (
    <ScrollView
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[
        s.paneContent,
        { paddingBottom: contentBottomPadding + 16 },
      ]}
    >
      {!q && (
        <View style={s.paneHeader}>
          <View style={[s.paneIconBadge, { backgroundColor: theme.surface, borderColor: theme.hairlineColor }]}>
            <activeCat.icon size={18} color={theme.inkHi} />
          </View>
          <View style={s.paneHeaderText}>
            <Text style={[s.paneTitle, { color: theme.inkHi }]}>{activeCat.label}</Text>
            <Text style={[s.paneLede, { color: theme.inkDim }]}>{activeCat.lede}</Text>
          </View>
        </View>
      )}

      {q ? (
        searchResults && searchResults.length > 0 ? (
          <View
            style={[
              s.card,
              {
                backgroundColor: theme.surface,
                borderColor: theme.hairlineColor,
                shadowOpacity: theme.isDark ? 0.24 : 0.05,
              },
            ]}
          >
            {searchResults.map((c, idx) => (
              <React.Fragment key={c.id}>
                {idx > 0 ? <Divider /> : null}
                <Pressable
                  onPress={() => setCategory(c.id)}
                  style={({ pressed }) => [
                    s.searchResultRow,
                    { backgroundColor: pressed ? theme.selectedTint : "transparent" },
                  ]}
                >
                  <View style={[s.iconTile, { backgroundColor: theme.panel }]}>
                    <c.icon size={16} color={theme.inkHi} />
                  </View>
                  <View style={s.rowText}>
                    <Text style={[s.rowTitle, { color: theme.inkHi }]}>{c.label}</Text>
                    <Text style={[s.rowNote, { color: theme.inkDim }]}>{c.lede}</Text>
                  </View>
                  <ChevronRight size={15} color={theme.inkGhost} />
                </Pressable>
              </React.Fragment>
            ))}
          </View>
        ) : (
          <Text style={[s.emptyText, { color: theme.inkDim }]}>No settings match &quot;{filter}&quot;</Text>
        )
      ) : (
        PANES[activeCategory]()
      )}
    </ScrollView>
  );

  return (
    <View style={s.root}>
      {/* Compact editorial header sitting cleanly below TopBar */}
      <View style={s.header}>
        <View style={s.headerText}>
          <Text style={[s.headerTitle, { color: theme.inkHi }]}>Settings</Text>
          <Text style={[s.headerSub, { color: theme.inkDim }]} numberOfLines={1}>
            Account, playback, AI providers & audio
          </Text>
        </View>
        <Pressable
          onPress={closeSettings}
          style={[s.closeBtn, { backgroundColor: theme.surface, borderColor: theme.hairlineColor }]}
          hitSlop={8}
          accessibilityLabel="Close settings"
        >
          <X size={16} color={theme.inkHi} />
        </Pressable>
      </View>

      {/* Search bar */}
      <View style={[s.searchBar, { backgroundColor: theme.surface, borderColor: theme.hairlineColor }]}>
        <Search size={15} color={theme.inkDim} />
        <TextInput
          value={filter}
          onChangeText={setFilter}
          placeholder="Search settings"
          placeholderTextColor={theme.inkFaint}
          returnKeyType="search"
          autoCapitalize="none"
          style={[s.searchInput, { color: theme.inkHi }]}
        />
        {filter ? (
          <Pressable onPress={() => setFilter("")} hitSlop={8}>
            <X size={15} color={theme.inkDim} />
          </Pressable>
        ) : null}
      </View>

      {isTablet ? (
        <View style={s.tabletLayout}>
          <View style={[s.sideRail, { borderRightColor: theme.hairlineColor }]}>
            {CategoryNav}
          </View>
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === "ios" ? "padding" : undefined}
          >
            {content}
          </KeyboardAvoidingView>
        </View>
      ) : (
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          {CategoryNav}
          {content}
        </KeyboardAvoidingView>
      )}
    </View>
  );
}

/* ------------------------------------------------------------------ styles */

const s = StyleSheet.create({
  root:                     { flex: 1 },
  header:                   { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 6, paddingBottom: 8 },
  headerText:               { flex: 1, minWidth: 0, paddingRight: 12 },
  headerTitle:              { fontSize: 28, fontWeight: "800", letterSpacing: -0.6 },
  headerSub:                { fontSize: 13, marginTop: 2 },
  closeBtn:                 { width: 38, height: 38, borderRadius: 19, borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center" },
  searchBar:                { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 16, marginTop: 4, marginBottom: 6, paddingHorizontal: 14, paddingVertical: 10, borderRadius: RADII.lg, borderWidth: StyleSheet.hairlineWidth },
  searchInput:              { flex: 1, fontSize: 14, paddingVertical: 0 },
  tabletLayout:             { flex: 1, flexDirection: "row" },
  sideRail:                 { width: 204, borderRightWidth: StyleSheet.hairlineWidth },
  tabRailVertical:          { flex: 1 },
  tabRailVerticalContent:   { paddingVertical: 8, paddingHorizontal: 8, gap: 2 },
  tabRailHorizontal:        { flexGrow: 0 },
  tabRailHorizontalContent: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 8, gap: 8 },
  tabItemVertical:          { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 10, paddingVertical: 10, borderRadius: RADII.md, minHeight: TOUCH_TARGET_MIN },
  tabItemHorizontal:        { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, paddingVertical: 9, borderRadius: RADII.pill, borderWidth: StyleSheet.hairlineWidth, minHeight: 38 },
  tabLabel:                 { fontSize: 14, fontWeight: "500" },
  tabPillLabel:             { fontSize: 13, fontWeight: "600" },
  paneContent:              { paddingHorizontal: 16, paddingTop: 8, gap: 0 },
  paneHeader:               { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 16 },
  paneIconBadge:            { width: 40, height: 40, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center" },
  paneHeaderText:           { flex: 1, minWidth: 0 },
  paneTitle:                { fontSize: 20, fontWeight: "700", letterSpacing: -0.3 },
  paneLede:                 { fontSize: 13, lineHeight: 18, marginTop: 2 },
  cardGroup:                { marginBottom: 20 },
  groupHeaderRow:           { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8, paddingHorizontal: 4 },
  groupHeader:              { fontSize: 11, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.7 },
  card:                     { borderRadius: RADII.xl, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden", shadowColor: "#000", shadowOffset: { width: 0, height: 4 }, shadowRadius: 10, elevation: 1 },
  cardNote:                 { fontSize: 12, lineHeight: 17, marginTop: 8, marginHorizontal: 6 },
  divider:                  { height: StyleSheet.hairlineWidth, marginLeft: 60 },
  row:                      { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 13, minHeight: TOUCH_TARGET_MIN },
  iconTile:                 { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  rowText:                  { flex: 1, minWidth: 0 },
  rowTitle:                 { fontSize: 15, fontWeight: "600" },
  rowNote:                  { fontSize: 12, lineHeight: 17, marginTop: 2 },
  rowRight:                 { flexShrink: 0 },
  pickChip:                 { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: RADII.pill, borderWidth: StyleSheet.hairlineWidth },
  pickText:                 { fontSize: 13, fontWeight: "600" },
  stepper:                  { flexDirection: "row", alignItems: "center", borderRadius: RADII.pill, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 4, paddingVertical: 2 },
  stepBtn:                  { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  stepLabel:                { fontSize: 17, fontWeight: "400", lineHeight: 20 },
  stepValue:                { minWidth: 42, textAlign: "center", fontSize: 13, fontWeight: "700" },
  statusPill:               { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 8, paddingVertical: 3, borderRadius: RADII.pill, borderWidth: StyleSheet.hairlineWidth },
  statusDot:                { width: 6, height: 6, borderRadius: 3 },
  statusPillText:           { fontSize: 11, fontWeight: "600" },
  idCard:                   { borderRadius: RADII.xl, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden", marginBottom: 20, shadowColor: "#000", shadowOffset: { width: 0, height: 4 }, shadowRadius: 10, elevation: 1 },
  idBanner:                 { height: 68, overflow: "hidden" },
  idWall:                   { flexDirection: "row", height: 68 },
  idTile:                   { flex: 1, height: 68 },
  idBody:                   { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingBottom: 14, marginTop: -18 },
  idAvatar:                 { width: 52, height: 52, borderRadius: 26, borderWidth: 3, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  idAvatarLetter:           { fontSize: 22, fontWeight: "800" },
  idText:                   { flex: 1, minWidth: 0, paddingTop: 14 },
  idNameRow:                { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  idName:                   { fontSize: 17, fontWeight: "700" },
  idUsername:               { fontSize: 12, marginTop: 2 },
  idSync:                   { fontSize: 12, marginTop: 3 },
  idActions:                { gap: 6, paddingTop: 14 },
  idBtn:                    { paddingHorizontal: 12, paddingVertical: 7, borderRadius: RADII.pill, borderWidth: StyleSheet.hairlineWidth, alignItems: "center" },
  idBtnLabel:               { fontSize: 12, fontWeight: "600" },
  keyInputRow:              { flexDirection: "row", alignItems: "center", gap: 8 },
  keyInput:                 { flex: 1, height: 38, borderRadius: RADII.md, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, fontSize: 13 },
  keyBtn:                   { height: 38, paddingHorizontal: 12, borderRadius: RADII.md, borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center", minWidth: 54 },
  keyBtnLabel:              { fontSize: 13, fontWeight: "600" },
  themeStrip:               { flexDirection: "row", gap: 8, paddingHorizontal: 14, paddingTop: 14, paddingBottom: 14 },
  themeChip:                { flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 12, paddingVertical: 8, borderRadius: RADII.pill, borderWidth: StyleSheet.hairlineWidth },
  themeSwatch:              { width: 16, height: 16, borderRadius: 8, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  themeSwatchDot:           { width: 7, height: 7, borderRadius: 3.5 },
  themeChipLabel:           { fontSize: 12, fontWeight: "600" },
  aboutBlock:               { alignItems: "center", paddingVertical: 26, marginBottom: 20, gap: 6, borderRadius: RADII.xl, borderWidth: StyleSheet.hairlineWidth },
  aboutVersion:             { fontSize: 14, fontWeight: "600", marginTop: 8 },
  aboutLicense:             { fontSize: 12, marginTop: 2 },
  discordPreviewCard:       { padding: 14, gap: 10 },
  discordPreviewHeader:     { fontSize: 10, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.7 },
  discordPreviewBody:       { flexDirection: "row", alignItems: "center", gap: 12 },
  discordPreviewArtWrap:    { width: 52, height: 52, position: "relative" },
  discordPreviewArt:        { width: 52, height: 52, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  discordPreviewBadge:      { position: "absolute", right: -3, bottom: -3, width: 20, height: 20, borderRadius: 10, borderWidth: 2 },
  discordCustomUrlWrap:     { paddingHorizontal: 14, paddingBottom: 12 },
  discordActionsRow:        { flexDirection: "row", alignItems: "center", gap: 8 },
  searchResultRow:          { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 13, minHeight: TOUCH_TARGET_MIN },
  emptyText:                { fontSize: 14, textAlign: "center", marginTop: 40 },
});
