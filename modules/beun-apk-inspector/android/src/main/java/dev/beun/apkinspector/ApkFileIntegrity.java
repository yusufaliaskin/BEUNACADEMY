package dev.beun.apkinspector;

import java.io.FileInputStream;
import java.io.IOException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HashSet;
import java.util.List;

public final class ApkFileIntegrity {
  private ApkFileIntegrity() {}

  public static boolean signersMatch(List<String> archive, List<String> current) {
    return !archive.isEmpty() && !current.isEmpty()
      && new HashSet<>(archive).equals(new HashSet<>(current));
  }

  public static boolean verify(String path, String expectedHex, long expectedSize)
      throws IOException, NoSuchAlgorithmException {
    if (expectedSize <= 0 || expectedHex == null || !expectedHex.matches("(?i)[a-f0-9]{64}")) return false;
    byte[] expected = new byte[32];
    for (int i = 0; i < expected.length; i++) {
      expected[i] = (byte) Integer.parseInt(expectedHex.substring(i * 2, i * 2 + 2), 16);
    }
    MessageDigest digest = MessageDigest.getInstance("SHA-256");
    long total = 0;
    byte[] buffer = new byte[64 * 1024];
    try (FileInputStream stream = new FileInputStream(path)) {
      int count;
      while ((count = stream.read(buffer)) != -1) {
        total += count;
        if (total > expectedSize) return false;
        digest.update(buffer, 0, count);
      }
    }
    return total == expectedSize && MessageDigest.isEqual(expected, digest.digest());
  }
}
