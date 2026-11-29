/**
 * Modal Confirmation & Prompt Dialog — mobile port of SOURCE Dialog in src/components/primitives.tsx.
 */
import React, { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useUI } from "../store/ui";
import { RADII, useTheme } from "../theme";
import { Btn } from "./primitives";

export function DialogModal() {
  const theme = useTheme();
  const dialog = useUI((s) => s.dialog);
  const close = useUI((s) => s.closeDialog);
  const [value, setValue] = useState("");

  useEffect(() => {
    setValue(dialog?.initialValue ?? "");
  }, [dialog]);

  if (!dialog) return null;

  const hasInput = dialog.initialValue !== undefined || !!dialog.placeholder;
  const isMultiline = (dialog.placeholder ?? "").includes("\n");

  const confirm = () => {
    const val = value;
    close();
    dialog.onConfirm(val);
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.backdrop}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={close} />
        <View
          style={[
            styles.card,
            { backgroundColor: theme.panel, borderColor: theme.hairlineColor },
          ]}
        >
          <Text style={[styles.title, { color: theme.inkHi }]}>{dialog.title}</Text>
          {!!dialog.body && (
            <Text style={[styles.body, { color: theme.inkDim }]}>{dialog.body}</Text>
          )}

          {hasInput && (
            <TextInput
              value={value}
              onChangeText={setValue}
              placeholder={dialog.placeholder}
              placeholderTextColor={theme.inkFaint}
              multiline={isMultiline}
              autoFocus
              returnKeyType={isMultiline ? "default" : "done"}
              onSubmitEditing={isMultiline ? undefined : confirm}
              style={[
                styles.input,
                isMultiline && styles.multilineInput,
                {
                  backgroundColor: theme.elevated,
                  borderColor: theme.hairlineColor,
                  color: theme.inkHi,
                },
              ]}
            />
          )}

          <View style={styles.actions}>
            {!dialog.notice && (
              <Btn variant="glass" size="sm" onPress={close}>
                {dialog.cancelLabel ?? "Cancel"}
              </Btn>
            )}
            <Btn variant={dialog.danger ? "danger" : "primary"} size="sm" onPress={confirm}>
              {dialog.confirmLabel ?? "OK"}
            </Btn>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.62)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 22,
  },
  card: {
    width: "100%",
    maxWidth: 440,
    borderRadius: RADII.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 22,
  },
  title: {
    fontSize: 18,
    fontWeight: "800",
    letterSpacing: -0.3,
  },
  body: {
    fontSize: 13.5,
    lineHeight: 20,
    marginTop: 8,
  },
  input: {
    marginTop: 14,
    minHeight: 46,
    borderRadius: RADII.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14.5,
  },
  multilineInput: {
    minHeight: 110,
    textAlignVertical: "top",
  },
  actions: {
    marginTop: 20,
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 10,
  },
});
