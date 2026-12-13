function parseNativeAbis(badging) {
  const line = badging.split(/\r?\n/).find((entry) => entry.startsWith('native-code:'));
  return line ? Array.from(line.matchAll(/'([^']+)'/g), (match) => match[1]) : [];
}

module.exports = { parseNativeAbis };
