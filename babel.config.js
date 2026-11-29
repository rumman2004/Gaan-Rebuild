const path = require("path");

module.exports = function (api) {
  api.cache(true);
  const presetExpo = require.resolve("babel-preset-expo", {
    paths: [__dirname, path.dirname(require.resolve("expo/package.json"))],
  });
  return {
    presets: [presetExpo],
    plugins: ["react-native-reanimated/plugin"],
  };
};
