/**
 * Native Bottom Action Sheet for Context & Overflow Menus — mobile equivalent of SOURCE src/components/ContextMenu.tsx.
 * Renders MenuItem[] with optional MenuSubject header, section headers, dividers, icons, checkmarks,
 * nested submenu drill-down, and danger styling with 44pt+ touch targets.
 */
import React, { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ArrowLeft, Check, ChevronRight, X } from "lucide-react-native";
import { useUI, type MenuItem } from "../store/ui";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../theme";
import { Artwork } from "./primitives";

export function ContextMenuSheet() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const menu = useUI((s) => s.contextMenu);
  const close = useUI((s) => s.closeContextMenu);
  const [submenuStack, setSubmenuStack] = useState<{ title: string; items: MenuItem[] }[]>([]);

  useEffect(() => {
    setSubmenuStack([]);
  }, [menu]);

  if (!menu) return null;

  const subjectItem = menu.items.find((it) => it.subject);
  const topItems = menu.items.filter((it) => !it.subject);
  const currentLevel = submenuStack[submenuStack.length - 1];
  const visibleItems = currentLevel ? currentLevel.items : topItems;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close}>
        <Pressable
          style={[
            styles.sheet,
            {
              backgroundColor: theme.panel,
              borderColor: theme.hairlineColor,
              paddingBottom: Math.max(18, insets.bottom + 8),
            },
          ]}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={styles.grabberWrap}>
            <View style={[styles.grabber, { backgroundColor: theme.inkGhost }]} />
          </View>

          {currentLevel ? (
            <View style={[styles.subHeader, { borderBottomColor: theme.hairlineColor }]}>
              <Pressable
                onPress={() => setSubmenuStack((s) => s.slice(0, -1))}
                hitSlop={10}
                accessibilityLabel="Back"
                style={styles.backBtn}
              >
                <ArrowLeft size={20} color={theme.inkHi} />
              </Pressable>
              <Text style={[styles.subTitle, { color: theme.inkHi }]} numberOfLines={1}>
                {currentLevel.title}
              </Text>
              <Pressable onPress={close} hitSlop={10} accessibilityLabel="Close" style={styles.backBtn}>
                <X size={20} color={theme.inkDim} />
              </Pressable>
            </View>
          ) : (
            subjectItem?.subject && (
              <View style={[styles.subjectRow, { borderBottomColor: theme.hairlineColor }]}>
                <Artwork
                  src={subjectItem.subject.thumb}
                  size={44}
                  radius={subjectItem.subject.round ? 22 : 8}
                  iconSize={18}
                />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.subjectTitle, { color: theme.inkHi }]} numberOfLines={1}>
                    {subjectItem.subject.title}
                  </Text>
                  {!!subjectItem.subject.subtitle && (
                    <Text style={[styles.subjectSub, { color: theme.inkDim }]} numberOfLines={1}>
                      {subjectItem.subject.subtitle}
                    </Text>
                  )}
                </View>
              </View>
            )
          )}

          <ScrollView style={styles.listScroll} contentContainerStyle={styles.listContent}>
            {visibleItems.map((item, idx) => {
              if (item.header) {
                return (
                  <Text key={`h-${idx}`} style={[styles.sectionHeader, { color: theme.inkFaint }]}>
                    {item.label}
                  </Text>
                );
              }
              const Icon = item.icon;
              const hasSubmenu = !!item.submenu?.length;
              const fg = item.danger ? theme.destructiveRed : theme.inkHi;

              return (
                <View key={`i-${idx}`}>
                  {item.separatorBefore && (
                    <View style={[styles.sep, { backgroundColor: theme.hairlineColor }]} />
                  )}
                  <Pressable
                    disabled={item.disabled}
                    onPress={() => {
                      if (hasSubmenu && item.submenu) {
                        setSubmenuStack((s) => [...s, { title: item.label || "More", items: item.submenu! }]);
                        return;
                      }
                      close();
                      item.action?.();
                    }}
                    accessibilityRole="menuitem"
                    style={({ pressed }) => [
                      styles.row,
                      {
                        opacity: item.disabled ? 0.42 : pressed ? 0.72 : 1,
                        backgroundColor: pressed ? theme.selectedTint : "transparent",
                      },
                    ]}
                  >
                    {Icon ? (
                      <Icon size={19} color={fg} />
                    ) : (
                      <View style={{ width: 19 }} />
                    )}
                    <Text style={[styles.rowLabel, { color: fg }]} numberOfLines={1}>
                      {item.label}
                    </Text>
                    {item.checked && <Check size={18} color={theme.accent} />}
                    {hasSubmenu && <ChevronRight size={18} color={theme.inkFaint} />}
                  </Pressable>
                </View>
              );
            })}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.58)",
    justifyContent: "flex-end",
  },
  sheet: {
    borderTopLeftRadius: RADII.xl,
    borderTopRightRadius: RADII.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    maxHeight: "78%",
  },
  grabberWrap: {
    alignItems: "center",
    paddingTop: 10,
    paddingBottom: 6,
  },
  grabber: {
    width: 38,
    height: 4,
    borderRadius: 2,
  },
  subjectRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  subjectTitle: {
    fontSize: 15.5,
    fontWeight: "700",
  },
  subjectSub: {
    fontSize: 13,
    marginTop: 2,
  },
  subHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
  subTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: "700",
    textAlign: "center",
  },
  listScroll: {
    paddingHorizontal: 10,
  },
  listContent: {
    paddingVertical: 6,
  },
  sectionHeader: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.6,
    textTransform: "uppercase",
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 6,
  },
  sep: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 12,
    marginVertical: 4,
  },
  row: {
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  rowLabel: {
    flex: 1,
    fontSize: 15,
    fontWeight: "600",
  },
});
