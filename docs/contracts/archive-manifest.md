# Archive Manifest — AXON Source Archive

- **Created:** 2026-11-26T14:23:53+03:00
- **Source Path:** `C:\Users\yusuf\Desktop\Axon`
- **Archive Path:** `C:\Users\yusuf\Desktop\_ARCHIVES\AXON-source-archive-2026-11-26.zip`
- **Source Preserved:** Yes (`C:\Users\yusuf\Desktop\Axon` was NOT deleted or modified)
- **File Count:** 61 files (61 zip entries verified via `System.IO.Compression.ZipFile::OpenRead`)
- **Archive Size:** 377,421 bytes
- **SHA256:** `AA2D7360E252FA068116D969D57778A6D2CEE0F5AE6CCB62A5E61EB4D34B8803`
- **Excluded Directories:** `node_modules`, `.expo`, `build`, `.gradle`, `Pods`, `.git`

## Important Observation
- Confirmed with `#4` (`@data-audit`): `C:\Users\yusuf\Desktop\Axon` contains the Axon `.ax` language/compiler/VM toolchain (`src`, `include`, `lib`, `tests`, `examples`, `ax.exe`, `axc.exe`, `axm.exe`, `axvm.exe`, `Makefile`, `build.ps1`), with 0 Supabase or legacy mobile LMS artifacts. The archive was still created and integrity-verified as requested.
- The legacy junction `C:\axon-build` points to `C:\Users\yusuf\Desktop\AXON Academy`, which does **not** exist on disk (`Test-Path "C:\Users\yusuf\Desktop\AXON Academy"` returned `False`).
- Other Desktop projects (`AXON Academy Web`, `OpenAtlas`, `BEUNAI`, etc.) were not touched.

## Verification & Restore Commands (PowerShell)
```powershell
# Verify SHA256
Get-FileHash -Path "C:\Users\yusuf\Desktop\_ARCHIVES\AXON-source-archive-2026-11-26.zip" -Algorithm SHA256

# Restore to a target directory
Expand-Archive -Path "C:\Users\yusuf\Desktop\_ARCHIVES\AXON-source-archive-2026-11-26.zip" -DestinationPath "C:\Users\yusuf\Desktop\Axon-restored"
```
