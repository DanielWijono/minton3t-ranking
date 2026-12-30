import { useCallback, useRef, useState } from "react";
import { resolvePlayers } from "./mintonApi";
import { resolveImportChoices, toImportPayload, type IdentityChoice, type IdentityChoices, type IdentityResult, type ImportPayload, type UploadRow } from "./rankingImport";

export function useIdentityReview() {
    const generation = useRef(0);
    const [rows, setRows] = useState<ImportPayload[]>([]);
    const [results, setResults] = useState<IdentityResult[]>([]);
    const [choices, setChoices] = useState<IdentityChoices>({});
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");

    const clear = useCallback(() => {
        generation.current++;
        setRows([]); setResults([]); setChoices({}); setLoading(false); setError("");
    }, []);

    const prepare = useCallback(async (uploadRows: UploadRow[]) => {
        const current = ++generation.current;
        const payload = toImportPayload(uploadRows);
        setRows(payload); setResults([]); setChoices({}); setError(""); setLoading(true);
        try {
            const resolved = await resolvePlayers(payload);
            if (current === generation.current) setResults(resolved);
        } catch (err) {
            if (current === generation.current) setError(err instanceof Error ? err.message : String(err));
        } finally {
            if (current === generation.current) setLoading(false);
        }
    }, []);

    function choose(index: number, choice?: IdentityChoice) {
        setChoices(previous => {
            const next = { ...previous };
            if (choice) next[index] = choice;
            else delete next[index];
            return next;
        });
    }

    const resolved = resolveImportChoices(rows, results, choices);
    return { rows, results, choices, loading, error, prepare, clear, choose, ...resolved,
        ready: resolved.ready && !loading && !error };
}

export type IdentityReview = ReturnType<typeof useIdentityReview>;
