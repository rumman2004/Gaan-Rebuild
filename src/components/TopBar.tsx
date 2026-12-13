/**
 * Top Bar — mobile port of SOURCE src/components/TopBar.tsx.
 *
 * Phone layout (width < 768):
 *   [Back] [Brand] ————stretch———— [Streak] [Avatar/Settings]
 *
 * Tablet layout (width ≥ 768):
 *   [Back] [Forward] [Brand] [Refresh] ——stretch——  [Search] [Streak] [Avatar]
 *
 * The brand mark taps back to Home. The avatar opens Settings.
 * Streak chip navigates to Replay. Search navigates to Search screen.
 */
import React from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ChevronLeft, ChevronRight, RefreshCw, Search, Settings, User } from "lucide-react-native";
import { useUI } from "../store/ui";
import { useSession, shownName } from "../store/session";
import { reloadHomeFeed } from "../services/recs/feed";
import { TOUCH_TARGET_MIN, useTheme } from "../theme";
import { avatarPublicUrl } from "../utils/avatar";
import { SUPABASE_PROJECT_REF, SUPABASE_URL } from "../utils/config";
import { BrandLogo, BrandWordmark } from "./BrandMark";
import { StreakChip } from "./Streak";

/* ------------------------------------------------------------------ avatar */

function AvatarButton({ onPress, active }: { onPress: () => void; active: boolean }) {
  const theme = useTheme();
  const session = useSession();
  const name = shownName(session);
  const letter = name ? name[0]!.toUpperCase() : session.mode === "account" ? "A" : null;
  const [imgFailed, setImgFailed] = React.useState(false);
  const avatarUrl = session.mode === "account"
    ? avatarPublicUrl(SUPABASE_URL || `https://${SUPABASE_PROJECT_REF}.supabase.co`, session.avatarPath, session.avatarUpdatedAt)
    : null;

  React.useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.circleBtn,
        {
          backgroundColor: active ? theme.accent : theme.elevated,
          borderColor: active ? theme.accent : theme.hairlineColor,
          opacity: pressed ? 0.72 : 1,
          overflow: "hidden",
        },
      ]}
      accessibilityRole="button"
      accessibilityLabel={session.mode === "account" ? "Account profile" : "Sign in or account"}
      hitSlop={4}
    >
      {avatarUrl && !imgFailed ? (
        <Image
          source={{ uri: avatarUrl }}
          cachePolicy="memory-disk"
          contentFit="cover"
          onError={() => setImgFailed(true)}
          style={{ width: "100%", height: "100%" }}
        />
      ) : letter ? (
        <Text style={[styles.avatarLetter, { color: active ? theme.onPrimary : theme.inkHi }]}>
          {letter}
        </Text>
      ) : (
        <User size={17} color={active ? theme.onPrimary : theme.inkHi} />
      )}
    </Pressable>
  );
}

/* ------------------------------------------------------------------ TopBar */

export function TopBar() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;

  const navigate     = useUI((s) => s.navigate);
  const goBack       = useUI((s) => s.goBack);
  const goForward    = useUI((s) => s.goForward);
  const canBack      = useUI((s) => s.canBack)();
  const canForward   = useUI((s) => s.canForward)();
  const view         = useUI((s) => s.view);
  const settingsOpen = useUI((s) => s.settingsOpen);
  const openSettings = useUI((s) => s.openSettings);
  const accountModal = useUI((s) => s.accountModal);
  const openAccountModal = useUI((s) => s.openAccountModal);
  const sessionMode  = useSession((s) => s.mode);
  const searchQuery  = useUI((s) => s.searchQuery);
  const setSearchQuery = useUI((s) => s.setSearchQuery);
  const bumpHomeReload = useUI((s) => s.bumpHomeReload);

  const goHome = () => navigate({ name: "home" });

  const handleRefresh = () => {
    if (view.name === "home") {
      bumpHomeReload();
      void reloadHomeFeed();
    }
  };

  const submitSearch = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    navigate({ name: "search" });
  };

  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: "transparent",
          paddingTop: insets.top,
        },
      ]}
    >
      <View style={styles.inner}>
        {/* Left cluster */}
        <View style={styles.leftCluster}>
          {isTablet ? (
            <>
              <Pressable
                onPress={goBack}
                disabled={!canBack}
                style={[styles.navBtn, !canBack && { opacity: 0.35 }]}
                accessibilityLabel="Go back"
                hitSlop={4}
              >
                <ChevronLeft size={22} color={theme.inkHi} />
              </Pressable>
              <Pressable
                onPress={goForward}
                disabled={!canForward}
                style={[styles.navBtn, !canForward && { opacity: 0.35 }]}
                accessibilityLabel="Go forward"
                hitSlop={4}
              >
                <ChevronRight size={22} color={theme.inkHi} />
              </Pressable>
            </>
          ) : canBack ? (
            <Pressable
              onPress={goBack}
              style={styles.navBtn}
              accessibilityLabel="Go back"
              hitSlop={4}
            >
              <ChevronLeft size={22} color={theme.inkHi} />
            </Pressable>
          ) : null}

          <Pressable onPress={goHome} style={styles.brandBtn} accessibilityLabel="GAAN Home">
            <BrandLogo size={28} />
            {isTablet && <BrandWordmark height={16} />}
          </Pressable>
        </View>

        {/* Centre: search field on tablet */}
        {isTablet && (
          <View style={[styles.searchWrap, { backgroundColor: theme.elevated, borderColor: theme.hairlineColor }]}>
            <Search size={14} color={theme.inkDim} />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              onSubmitEditing={() => submitSearch(searchQuery)}
              returnKeyType="search"
              placeholder="Search"
              placeholderTextColor={theme.inkGhost}
              style={[styles.searchInput, { color: theme.inkHi }]}
            />
          </View>
        )}

        {/* Right cluster: 1. Streak, 2. Account, 3. Settings */}
        <View style={styles.rightCluster}>
          {isTablet && (
            <Pressable
              onPress={handleRefresh}
              style={styles.navBtn}
              accessibilityLabel="Refresh"
              hitSlop={4}
            >
              <RefreshCw size={18} color={theme.inkHi} />
            </Pressable>
          )}
          <StreakChip />
          <AvatarButton
            onPress={() => openAccountModal(sessionMode === "account" ? "profile" : "signin")}
            active={accountModal !== null}
          />
          <Pressable
            onPress={() => openSettings()}
            style={({ pressed }) => [
              styles.circleBtn,
              {
                backgroundColor: settingsOpen ? theme.accent : theme.elevated,
                borderColor: settingsOpen ? theme.accent : theme.hairlineColor,
                opacity: pressed ? 0.72 : 1,
              },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Open settings"
            hitSlop={4}
          >
            <Settings size={17} color={settingsOpen ? theme.onPrimary : theme.inkHi} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ styles */

const styles = StyleSheet.create({
  bar: {
    zIndex: 100,
  },
  inner: {
    flexDirection: "row",
    alignItems: "center",
    height: 52,
    paddingHorizontal: 12,
    gap: 4,
  },
  leftCluster: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  rightCluster: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginLeft: "auto",
  },
  navBtn: {
    width: TOUCH_TARGET_MIN,
    height: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
  },
  brandBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  searchWrap: {
    flex: 1,
    maxWidth: 480,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    marginHorizontal: 12,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 0,
  },
  circleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarLetter: {
    fontSize: 14,
    fontWeight: "800",
  },
});
