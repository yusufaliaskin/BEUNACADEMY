package dev.beun.apkinspector;

import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** Checks the signed APK's actual native ABIs against release metadata and the device. */
public final class ApkAbiCompatibility {
  private ApkAbiCompatibility() {}

  public static boolean matches(Set<String> apkAbis, List<String> manifestAbis, List<String> deviceAbis) {
    return !apkAbis.isEmpty()
      && apkAbis.equals(new HashSet<>(manifestAbis))
      && !Collections.disjoint(apkAbis, deviceAbis);
  }
}
