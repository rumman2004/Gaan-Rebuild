import { defineConfig } from "eslint/config";
import expoConfig from "eslint-config-expo/flat.js";

export default defineConfig([
  expoConfig,
  {
    ignores: [
      "dist/**",
      ".expo/**",
      "android/**",
      "ios/**",
      "coverage/**",
      "plugins/**",
      "modules/**",
      "babel.config.js",
      "jest.config.js",
    ],
  },
  {
    rules: {
      // React Compiler rules in eslint-plugin-react-hooks v7 flag idiomatic RN
      // Animated.Value useRef().current and async fetch state resets.
      "react-hooks/refs": "off",
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/purity": "off",
      "react-hooks/preserve-manual-memoization": "off",
      "react-hooks/immutability": "off",
    },
  },
]);
