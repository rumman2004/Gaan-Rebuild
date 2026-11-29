const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expoConfig,
  {
    ignores: [
      "dist/**",
      ".expo/**",
      "android/**",
      "ios/**",
      "coverage/**",
      "plugins/**",
      "babel.config.js",
      "jest.config.js",
    ],
  },
]);
