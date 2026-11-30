/**
 * GreetingHeaderSection — clean time-of-day greeting with personalized user name.
 * Streak, Account, and Settings actions live cleanly in the unified TopBar above.
 */
import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { shownName, useSession } from "../../store/session";
import { SPACING, TYPOGRAPHY, useTheme } from "../../theme";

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

  return (
    <View style={styles.container}>
      <Text style={[TYPOGRAPHY.display, { color: theme.inkHi }]} numberOfLines={1}>
        {timeGreeting()}
      </Text>
      {!!name && (
        <Text style={[TYPOGRAPHY.sub, { color: theme.inkDim, marginTop: 2 }]} numberOfLines={1}>
          Welcome back, {name}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: SPACING.lg,
    marginBottom: SPACING.lg,
  },
});
