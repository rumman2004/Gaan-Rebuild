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
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ChevronLeft, ChevronRight, RefreshCw, Search } from "lucide-react-native";
import { useUI } from "../store/ui";
import { useSession, shownName } from "../store/session";
import { reloadHomeFeed } from "../services/recs/feed";
import { TOUCH_TARGET_MIN, useTheme } from "../theme";
import { BrandLogo, BrandWordmark } from "./BrandMark";
import { StreakChip } from "./Streak";

/* ------------------------------------------------------------------ avatar */

function AvatarButton({ onPress, active }: { onPress: () => void; active: boolean }) {
  const theme = useTheme();
  const session = useSession();
  const name = shownName(session);
  const letter = name ? name[0]!.toUpperCase() : session.mode === "account" ? "A" : "G";

  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.avatar,
        {
          backgroundColor: active ? theme.accent : theme.elevated,
          borderColor: active ? theme.accent : theme.hairlineStrongColor,
        },
      ]}
      accessibilityRole="button"
      accessibilityLabel="Open Settings"
      hitSlop={4}
    >
      <Text style={[styles.avatarLetter, { color: active ? theme.base : theme.inkHi }]}>
        {letter}
      </Text>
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
          backgroundColor: theme.chromeGlassBg,
          paddingTop: insets.top,
          borderBottomColor: theme.hairlineColor,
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

        {/* Right cluster */}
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
          <AvatarButton onPress={() => openSettings()} active={settingsOpen} />
        </View>
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ styles */

const styles = StyleSheet.create({
  bar: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    zIndex: 100,
  },
  inner: {
    flexDirection: "row",
    alignItems: "center",
    height: 52,
    paddingHorizontal: 8,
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
    gap: 4,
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
    paddingHorizontal: 6,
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
  avatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 4,
  },
  avatarLetter: {
    fontSize: 14,
    fontWeight: "700",
  },
});
