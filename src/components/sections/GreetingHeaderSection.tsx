/**
 * GreetingHeaderSection — Home header with user avatar + time-of-day greeting.
 * Shows cached profile picture with initial-letter fallback when signed in or named.
 */
import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { shownName, useSession } from "../../store/session";
import { SPACING, TYPOGRAPHY, useTheme } from "../../theme";
import { avatarFor, avatarPublicUrl } from "../../utils/avatar";
import { SUPABASE_PROJECT_REF, SUPABASE_URL } from "../../utils/config";

function timeGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

export function GreetingHeaderSection() {
  const theme = useTheme();
  const session = useSession();
  const name = shownName(session);
  const { color, letter } = avatarFor(session.mode, session.username, name);
  const avatarUrl =
    session.mode === "account"
      ? avatarPublicUrl(SUPABASE_URL || `https://${SUPABASE_PROJECT_REF}.supabase.co`, session.avatarPath, session.avatarUpdatedAt)
      : null;
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  return (
    <View style={styles.container}>
      <View style={styles.row}>
        <View style={[styles.avatar, { backgroundColor: color }]}>
          {avatarUrl && !imgFailed ? (
            <Image
              source={{ uri: avatarUrl }}
              cachePolicy="memory-disk"
              contentFit="cover"
              onError={() => setImgFailed(true)}
              style={StyleSheet.absoluteFill}
            />
          ) : (
            <Text style={styles.avatarLetter}>{letter}</Text>
          )}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[TYPOGRAPHY.display, { color: theme.inkHi }]} numberOfLines={1}>
            {timeGreeting()}
          </Text>
          {!!name && (
            <Text style={[TYPOGRAPHY.sub, { color: theme.inkDim, marginTop: 2 }]} numberOfLines={1}>
              Welcome back, {name}
            </Text>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: SPACING.lg,
    marginBottom: SPACING.lg,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarLetter: {
    fontSize: 17,
    fontWeight: "800",
    color: "rgba(0,0,0,0.85)",
  },
});
