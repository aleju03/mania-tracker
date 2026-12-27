import JSZip from "jszip";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  buildSkinAssetGroups,
  extractSkinIniStageReferences,
  normalizeSkinArchivePath,
  type SkinAssetGroup,
  type SkinIniStageReference,
} from "../../lib/skin-asset-explorer";
import { skinOskFileUrl, type SkinSummary } from "../../lib/skins";

export type SkinArchiveState =
  | { phase: "idle" }
  | { phase: "loading" }
  | { phase: "error" }
  | {
      phase: "ready";
      groups: SkinAssetGroup[];
      stageRefs: SkinIniStageReference[];
      // Each file's checksum from the archive's own listing: two paths with
      // the same one hold the same picture.
      checksums: Map<string, number>;
    };

// A skin's stored .osk, read on demand (the CORS-safe stream, not the counted
// download) and kept until the skin moves to another build. Files come out one
// at a time as object URLs, which are revoked together.
export function useSkinArchive(skin: SkinSummary): {
  archive: SkinArchiveState;
  // True once the archive is read.
  load: () => Promise<boolean>;
  resolve: (path: string) => Promise<string | null>;
} {
  const [archive, setArchive] = useState<SkinArchiveState>({ phase: "idle" });
  const filesRef = useRef<Map<string, JSZip.JSZipObject>>(new Map());
  const objectUrlsRef = useRef<Map<string, string>>(new Map());
  const oskUrl = skinOskFileUrl(skin);
  const currentUrlRef = useRef(oskUrl);
  currentUrlRef.current = oskUrl;

  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      for (const url of urls.values()) URL.revokeObjectURL(url);
      urls.clear();
      filesRef.current = new Map();
      setArchive({ phase: "idle" });
    };
  }, [oskUrl]);

  const resolve = useCallback(async (path: string): Promise<string | null> => {
    const existing = objectUrlsRef.current.get(path);
    if (existing) return existing;
    const file = filesRef.current.get(path);
    if (!file) return null;
    try {
      const url = URL.createObjectURL(await file.async("blob"));
      const raced = objectUrlsRef.current.get(path);
      // Another caller got there first, or the skin moved on meanwhile.
      if (raced || filesRef.current.get(path) !== file) {
        URL.revokeObjectURL(url);
        return raced ?? null;
      }
      objectUrlsRef.current.set(path, url);
      return url;
    } catch {
      return null;
    }
  }, []);

  const load = useCallback(async (): Promise<boolean> => {
    if (!oskUrl) return false;
    setArchive({ phase: "loading" });
    try {
      const response = await fetch(oskUrl, { credentials: "omit" });
      if (!response.ok) throw new Error(`Server ${response.status}`);
      const zip = await JSZip.loadAsync(await response.arrayBuffer());
      const files = new Map<string, JSZip.JSZipObject>();
      const checksums = new Map<string, number>();
      const listing: Array<{ path: string; size: number }> = [];
      for (const file of Object.values(zip.files)) {
        if (file.dir) continue;
        const path = normalizeSkinArchivePath(file.name);
        // jszip does not type what it read from the central directory.
        const data = (file as unknown as { _data?: { uncompressedSize?: number; crc32?: number } })._data;
        files.set(path, file);
        if (data?.crc32 != null) checksums.set(path, data.crc32);
        listing.push({ path, size: data?.uncompressedSize ?? 1 });
      }
      const iniFile = zip.file(/(^|\/)skin\.ini$/i)[0];
      const ini = iniFile ? await iniFile.async("string").catch(() => "") : "";
      if (currentUrlRef.current !== oskUrl) return false;
      filesRef.current = files;
      setArchive({
        phase: "ready",
        groups: buildSkinAssetGroups(listing),
        stageRefs: ini ? extractSkinIniStageReferences(ini) : [],
        checksums,
      });
      return true;
    } catch {
      if (currentUrlRef.current === oskUrl) setArchive({ phase: "error" });
      return false;
    }
  }, [oskUrl]);

  return { archive, load, resolve };
}
