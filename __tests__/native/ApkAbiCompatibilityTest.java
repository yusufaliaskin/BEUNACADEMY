package dev.beun.apkinspector;

import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.nio.file.StandardOpenOption;

public final class ApkAbiCompatibilityTest {
  private static void expect(boolean expected, boolean actual) {
    if (expected != actual) throw new AssertionError("Unexpected ABI compatibility result");
  }

  public static void main(String[] args) throws Exception {
    expect(true, ApkAbiCompatibility.matches(new HashSet<>(Arrays.asList("arm64-v8a")),
      Arrays.asList("arm64-v8a"), Arrays.asList("arm64-v8a", "armeabi-v7a")));
    expect(false, ApkAbiCompatibility.matches(new HashSet<>(Arrays.asList("x86_64")),
      Arrays.asList("arm64-v8a"), Arrays.asList("arm64-v8a")));
    expect(false, ApkAbiCompatibility.matches(new HashSet<>(Arrays.asList("arm64-v8a")),
      Arrays.asList("arm64-v8a", "x86_64"), Arrays.asList("arm64-v8a")));
    expect(false, ApkAbiCompatibility.matches(Collections.emptySet(),
      Arrays.asList("arm64-v8a"), Arrays.asList("arm64-v8a")));
    expect(false, ApkAbiCompatibility.matches(new HashSet<>(Arrays.asList("x86_64")),
      Arrays.asList("x86_64"), Arrays.asList("arm64-v8a")));
    expect(true, ApkAbiCompatibility.matches(new HashSet<>(Arrays.asList("arm64-v8a", "x86_64")),
      Arrays.asList("x86_64", "arm64-v8a"), Arrays.asList("arm64-v8a")));
    expect(true, ApkFileIntegrity.signersMatch(Arrays.asList("a", "b"), Arrays.asList("b", "a")));
    expect(false, ApkFileIntegrity.signersMatch(Arrays.asList("a", "b"), Arrays.asList("a")));
    expect(false, ApkFileIntegrity.signersMatch(Collections.emptyList(), Collections.emptyList()));
    Files.write(Paths.get(args[0]), new byte[] {97, 98, 99}, StandardOpenOption.CREATE_NEW);
    String digest = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
    expect(true, ApkFileIntegrity.verify(args[0], digest, 3));
    expect(false, ApkFileIntegrity.verify(args[0], digest, 4));
    expect(false, ApkFileIntegrity.verify(args[0], "0".repeat(64), 3));
    expect(false, ApkFileIntegrity.verify(args[0], "malformed", 3));
    System.out.println("APK ABI, signer and streaming integrity: 13 cases passed");
  }
}
