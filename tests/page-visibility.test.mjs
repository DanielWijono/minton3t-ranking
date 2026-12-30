import { test } from "node:test";
import assert from "node:assert/strict";
import { canChangePageVisibility, isPageVisible, publicHome } from "../lib/pageVisibility.ts";

test("public navigation selects only an enabled page", () => {
    for (const leaderboard of [true,false]) {
        for (const points of [true,false]) {
            for (const rankMovement of [true,false]) {
                const visibility = {
                    leaderboard_visible:leaderboard,
                    points_visible:points,
                    rank_movement_visible:rankMovement,
                };
                assert.equal(isPageVisible(visibility,"rank_movement_visible"),rankMovement);
                assert.equal(publicHome(visibility),leaderboard?"/":points?"/points":rankMovement?"/rank-movement":null);
            }
        }
    }
});

test("existing two settings work before the new migration; loading is not visible", () => {
    const legacy = {leaderboard_visible:false,points_visible:false};
    assert.equal(isPageVisible(legacy,"rank_movement_visible"),true);
    assert.equal(publicHome(legacy),"/rank-movement");
    assert.equal(isPageVisible(null,"rank_movement_visible"),false);
    assert.equal(publicHome(null),null);
});

test("the final visible page cannot be switched off, but another page can be enabled", () => {
    const allOff = {leaderboard_visible:false,points_visible:false,rank_movement_visible:false};
    for (const setting of Object.keys(allOff)) {
        const onlyOne = {...allOff,[setting]:true};
        const another = Object.keys(allOff).find(key=>key!==setting);
        assert.equal(canChangePageVisibility(onlyOne,setting,false),false);
        assert.equal(canChangePageVisibility(onlyOne,another,true),true);
        assert.equal(canChangePageVisibility({...onlyOne,[another]:true},setting,false),true);
        assert.equal(canChangePageVisibility(allOff,setting,true),true);
    }
    assert.equal(canChangePageVisibility(null,"points_visible",true),false);
});
