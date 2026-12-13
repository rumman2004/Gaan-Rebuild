/**
 * Listen-Together Room Panel & Phone Bottom Sheet — ported from SOURCE src/components/RoomPanel.tsx.
 */
import React, { useState } from "react";
import { Image } from "expo-image";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as Clipboard from "expo-clipboard";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Copy, Crown, LogOut, MoreHorizontal, Share2, Users, X } from "lucide-react-native";
import * as roomsSvc from "../services/rooms";
import { joinRoom, leaveRoom, startRoom } from "../services/roomsController";
import { useRoom } from "../store/room";
import { useSession } from "../store/session";
import { errorMessage } from "../store/spotify";
import { useUI } from "../store/ui";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../theme";
import type { RoomView } from "../types";
import { avatarPublicUrl } from "../utils/avatar";
import { SUPABASE_PROJECT_REF, SUPABASE_URL } from "../utils/config";
import { inviteLink, roomCodeIn } from "../utils/roomSync";
import { Btn, Switch } from "./primitives";

const AWAY_MS = 75_000;

function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 45) return "now";
  if (s < 3600) return `${Math.round(s / 60)}m`;
  return `${Math.round(s / 3600)}h`;
}

async function copyText(text: string, what: string) {
  try {
    await Clipboard.setStringAsync(text);
    useUI.getState().toast(`${what} copied`, "success");
  } catch {
    useUI.getState().toast(`Couldn't copy ${what.toLowerCase()}`, "error");
  }
}

function hostAction(run: () => Promise<RoomView>) {
  void run().catch((err: unknown) =>
    useUI.getState().toast(errorMessage(err, "The room didn't take that"), "error")
  );
}

function RoomLobby() {
  const theme = useTheme();
  const busy = useRoom((s) => s.busy);
  const [code, setCode] = useState("");
  const valid = roomCodeIn(code);

  const onJoin = () => {
    if (valid) void joinRoom(valid);
    else useUI.getState().toast("A room code is 6 letters and numbers, like K7M2QX", "error");
  };

  return (
    <View style={{ gap: 18 }}>
      <View style={{ gap: 10 }}>
        <View style={[styles.heroIcon, { backgroundColor: theme.elevated }]}>
          <Users size={24} color={theme.inkHi} />
        </View>
        <Text style={[styles.h3, { color: theme.inkHi }]}>Listen together</Text>
        <Text style={[styles.desc, { color: theme.inkDim }]}>
          Everyone in a room hears the same song at the same moment, and anyone can pick what plays next.
        </Text>
      </View>

      <Btn variant="white" disabled={busy} onPress={() => void startRoom()}>
        Start a room
      </Btn>

      <View style={{ gap: 8 }}>
        <Text style={[styles.micro, { color: theme.inkFaint }]}>OR JOIN ONE</Text>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <TextInput
            value={code}
            onChangeText={setCode}
            onSubmitEditing={onJoin}
            placeholder="Room code or link"
            placeholderTextColor={theme.inkFaint}
            autoCapitalize="characters"
            autoCorrect={false}
            returnKeyType="go"
            style={[
              styles.codeInput,
              { backgroundColor: theme.elevated, borderColor: theme.hairlineColor, color: theme.inkHi },
            ]}
          />
          <Btn variant="glass" size="sm" disabled={busy || !code.trim()} onPress={onJoin}>
            Join
          </Btn>
        </View>
      </View>

      <Text style={{ fontSize: 12.5, lineHeight: 18, color: theme.inkFaint }}>
        What you&apos;re playing is set aside while you&apos;re in a room and comes back when you leave. Songs stored locally on device can&apos;t play in a room.
      </Text>
    </View>
  );
}

function ActiveRoomView({ view }: { view: RoomView }) {
  const theme = useTheme();
  const s = view.state!;
  const busy = useRoom((st) => st.busy);
  const iHost = view.me === s.hostId;
  const host = s.members.find((m) => m.userId === s.hostId);
  const now = Date.now() + view.offsetMs;

  const openMemberMenu = (userId: string, name: string) => {
    useUI.getState().openContextMenu(0, 0, [
      { label: `Make ${name} the host`, action: () => hostAction(() => roomsSvc.makeHost(userId)) },
      { label: `Remove ${name}`, danger: true, action: () => hostAction(() => roomsSvc.removeMember(userId)) },
    ]);
  };

  return (
    <View style={{ gap: 20 }}>
      <View style={[styles.codeCard, { backgroundColor: theme.elevated, borderColor: theme.hairlineColor }]}>
        <Text style={[styles.micro, { color: theme.inkFaint }]}>ROOM CODE</Text>
        <Text style={[styles.bigCode, { color: theme.inkHi }]}>{s.code}</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
          <Btn variant="white" size="sm" icon={Copy} onPress={() => void copyText(inviteLink(s.code), "Invite link")}>
            Invite link
          </Btn>
          <Btn variant="glass" size="sm" onPress={() => void copyText(s.code, "Code")}>
            Copy code
          </Btn>
          <Btn
            variant="glass"
            size="sm"
            icon={Share2}
            onPress={() =>
              void Share.share({
                message: `Join my GAAN room (${s.code}): ${inviteLink(s.code)}`,
              }).catch(() => undefined)
            }
          >
            Share
          </Btn>
        </View>
      </View>

      <View style={{ gap: 8 }}>
        <Text style={[styles.sectionHead, { color: theme.inkHi }]}>
          {s.members.length} {s.members.length === 1 ? "listener" : "listeners"}
        </Text>
        {s.members.map((m) => {
          const away = now - m.lastSeenMs > AWAY_MS;
          const me = m.userId === view.me;
          const memberUrl = avatarPublicUrl(
            SUPABASE_URL || `https://${SUPABASE_PROJECT_REF}.supabase.co`,
            m.avatarPath,
            m.avatarUpdatedAt
          );
          return (
            <View key={m.userId} style={styles.memberRow}>
              <View style={[styles.avatar, { backgroundColor: theme.elevated, opacity: away ? 0.5 : 1, overflow: "hidden" }]}>
                {memberUrl ? (
                  <Image
                    source={{ uri: memberUrl }}
                    cachePolicy="memory-disk"
                    contentFit="cover"
                    style={StyleSheet.absoluteFill}
                  />
                ) : (
                  <Text style={{ fontSize: 13.5, fontWeight: "800", color: theme.inkHi }}>
                    {m.name.slice(0, 1).toUpperCase()}
                  </Text>
                )}
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontSize: 14.5, fontWeight: "700", color: away ? theme.inkDim : theme.inkHi }} numberOfLines={1}>
                  {m.name}
                  {me ? " (you)" : ""}
                </Text>
                <Text style={{ fontSize: 12, color: theme.inkFaint }}>
                  {m.userId === s.hostId ? "Host" : away ? "Away" : "Listening"}
                </Text>
              </View>
              {m.userId === s.hostId && <Crown size={17} color={theme.accent} />}
              {iHost && !me && (
                <Pressable onPress={() => openMemberMenu(m.userId, m.name)} hitSlop={8} style={styles.memberMore}>
                  <MoreHorizontal size={18} color={theme.inkDim} />
                </Pressable>
              )}
            </View>
          );
        })}
      </View>

      <View style={styles.toggleRow}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 14.5, fontWeight: "600", color: theme.inkHi }}>
            Only the host controls the music
          </Text>
          <Text style={{ fontSize: 12, color: theme.inkDim, marginTop: 2 }}>
            {s.hostOnly
              ? `${iHost ? "Only you" : `Only ${host?.name ?? "the host"}`} can play, skip or edit queue`
              : "Anyone in the room can play, skip or edit queue"}
          </Text>
        </View>
        <Switch
          checked={s.hostOnly}
          disabled={!iHost}
          label="Only the host controls music"
          onChange={(on) => hostAction(() => roomsSvc.setHostOnly(on))}
        />
      </View>

      {s.activity.length > 0 && (
        <View style={{ gap: 8 }}>
          <Text style={[styles.sectionHead, { color: theme.inkHi }]}>Lately</Text>
          {s.activity.slice(0, 8).map((a) => (
            <View key={`${a.atMs}-${a.text}`} style={styles.activityRow}>
              <Text style={{ flex: 1, fontSize: 13, color: theme.ink }}>{a.text}</Text>
              <Text style={{ fontSize: 12, color: theme.inkFaint, fontVariant: ["tabular-nums"] }}>
                {ago(now - a.atMs)}
              </Text>
            </View>
          ))}
        </View>
      )}

      <Btn variant="danger" icon={LogOut} disabled={busy} onPress={() => void leaveRoom()}>
        Leave room
      </Btn>
    </View>
  );
}

export function RoomPanel({ onClose }: { onClose?: () => void }) {
  const theme = useTheme();
  const signedIn = useSession((s) => s.mode) === "account";
  const view = useRoom((s) => s.view);

  return (
    <View style={{ flex: 1 }}>
      <View style={[styles.headerBar, { borderBottomColor: theme.hairlineColor }]}>
        <Text style={[styles.headerTitle, { color: theme.inkHi }]}>Room</Text>
        {onClose && (
          <Pressable onPress={onClose} hitSlop={8} style={styles.closeBtn} accessibilityLabel="Close room panel">
            <X size={20} color={theme.inkDim} />
          </Pressable>
        )}
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {view.state ? (
          <ActiveRoomView view={view} />
        ) : signedIn ? (
          <RoomLobby />
        ) : (
          <View style={{ gap: 14 }}>
            <Text style={[styles.h3, { color: theme.inkHi }]}>Listen together</Text>
            <Text style={[styles.desc, { color: theme.inkDim }]}>
              Rooms let friends hear the same song at the same moment. They need a GAAN account so everyone sees who is listening.
            </Text>
            <Btn
              variant="white"
              onPress={() => {
                onClose?.();
                useUI.getState().openAccountModal("signin");
              }}
            >
              Sign in or create an account
            </Btn>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

export function RoomSheetModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  if (!visible) return null;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.panel,
              borderColor: theme.hairlineColor,
              paddingBottom: Math.max(16, insets.bottom + 8),
            },
          ]}
        >
          <RoomPanel onClose={onClose} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.6)",
    justifyContent: "flex-end",
  },
  sheet: {
    height: "82%",
    borderTopLeftRadius: RADII.xl,
    borderTopRightRadius: RADII.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  headerBar: {
    height: 54,
    paddingHorizontal: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: "800",
  },
  closeBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
  scrollContent: {
    padding: 18,
    paddingBottom: 36,
  },
  heroIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  h3: {
    fontSize: 18,
    fontWeight: "800",
  },
  desc: {
    fontSize: 13.5,
    lineHeight: 20,
  },
  micro: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.2,
  },
  codeInput: {
    flex: 1,
    minHeight: 44,
    borderRadius: RADII.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    fontSize: 14.5,
  },
  codeCard: {
    padding: 16,
    borderRadius: RADII.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  bigCode: {
    fontSize: 28,
    fontWeight: "900",
    letterSpacing: 6,
    marginTop: 4,
  },
  sectionHead: {
    fontSize: 15,
    fontWeight: "800",
  },
  memberRow: {
    minHeight: TOUCH_TARGET_MIN,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  memberMore: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  activityRow: {
    flexDirection: "row",
    gap: 10,
    alignItems: "baseline",
  },
});
