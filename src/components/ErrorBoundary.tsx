/**
 * Application Error Boundary — ported from SOURCE src/components/ErrorBoundary.tsx.
 */
import React, { Component, type ErrorInfo, type ReactNode } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { AlertTriangle } from "lucide-react-native";
import { Btn } from "./primitives";

interface Props {
  children: ReactNode;
  onReset?: () => void;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[GAAN] renderer crashed:", error, info.componentStack);
  }

  reset = (): void => {
    this.setState({ error: null });
    this.props.onReset?.();
  };

  render(): ReactNode {
    if (this.state.error) {
      return (
        <View style={styles.root}>
          <View style={styles.card}>
            <View style={styles.iconBox}>
              <AlertTriangle size={28} color="#fbbf24" />
            </View>
            <Text style={styles.title}>Something went wrong</Text>
            <Text style={styles.body}>
              GAAN hit an unexpected error. Your library is safe — reloading this view usually fixes it.
            </Text>
            <ScrollView style={styles.details} contentContainerStyle={{ padding: 12 }}>
              <Text style={styles.detailsText}>{this.state.error.message}</Text>
            </ScrollView>
            <Btn variant="primary" onPress={this.reset} style={{ marginTop: 18 }}>
              Reload view
            </Btn>
          </View>
        </View>
      );
    }
    return this.props.children;
  }
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#000000",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  card: {
    width: "100%",
    maxWidth: 400,
    alignItems: "center",
  },
  iconBox: {
    width: 64,
    height: 64,
    borderRadius: 18,
    backgroundColor: "rgba(255,255,255,0.08)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  title: {
    fontSize: 20,
    fontWeight: "800",
    color: "#ffffff",
    marginBottom: 8,
  },
  body: {
    fontSize: 14,
    color: "#a7a7a7",
    textAlign: "center",
    lineHeight: 20,
  },
  details: {
    marginTop: 16,
    maxHeight: 110,
    width: "100%",
    borderRadius: 10,
    backgroundColor: "rgba(255,255,255,0.06)",
  },
  detailsText: {
    fontSize: 12,
    color: "#9ca3af",
  },
});
