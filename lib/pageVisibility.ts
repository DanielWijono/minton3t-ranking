export type Visibility = {
    leaderboard_visible: boolean;
    points_visible: boolean;
    // Undefined while the database still has the original two settings.
    rank_movement_visible?: boolean;
};

export type VisibilitySetting = keyof Visibility;
export const MIN_VISIBLE_PAGE_MESSAGE = "At least one public page must remain visible.";

export function isPageVisible(visibility: Visibility | null, setting: VisibilitySetting): boolean {
    if (!visibility) return false;
    return visibility[setting] ?? (setting === "rank_movement_visible");
}

export function publicHome(visibility: Visibility | null) {
    if (isPageVisible(visibility, "leaderboard_visible")) return "/";
    if (isPageVisible(visibility, "points_visible")) return "/points";
    if (isPageVisible(visibility, "rank_movement_visible")) return "/rank-movement";
    return null;
}

export function canChangePageVisibility(visibility: Visibility | null, setting: VisibilitySetting, visible: boolean) {
    if (!visibility) return false;
    return publicHome({ ...visibility, [setting]: visible }) !== null;
}
