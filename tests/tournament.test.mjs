import { test } from "node:test";
import assert from "node:assert/strict";
import { accumulatePointHistory, canEnterMatch, getPointPodium, getPoints, isPairUsed, isSamePair, reservedPlayerIds, rankPoints, rankPublicPoints, validateMatch, jktDate, formatPoints } from "../lib/tournament.ts";

const date = jktDate();
const draft = { round:"Prelim",date,a:"pair-a",b:"pair-b",sa:"21",sb:"15",bye:false };
const result = { id:"result",tournament_id:"event",round:"R32",played_at:date,pair_a_id:"pair-a",pair_b_id:"pair-b",score_a:21,score_b:15,is_bye:false,created_at:date };
const row = { tournament_id:"event",player_id:"a",full_name:"A",alternate_name:null,username:"a",played:1,wins:1,losses:0,byes:0,points:2 };

test("tournament points are independent of the round", () => {
    assert.equal(getPoints(true),2);
    assert.equal(getPoints(false),1);
    assert.equal(formatPoints(getPoints(true)),"2");
});
test("no daily cap and no progression restriction", () => {
    assert.equal(validateMatch(draft,Array.from({length:8},(_,i)=>({...result,id:String(i),round:"Prelim"}))),"");
    assert.equal(validateMatch({...draft,round:"F"},[]),"");
});
test("score and participants must be valid", () => {
    for (const patch of [{sa:""},{sa:"-1"},{sb:"1000"},{sb:"21"},{b:"pair-a"},{date:"2999-01-01"}]) assert.notEqual(validateMatch({...draft,...patch},[]),"");
    assert.equal(validateMatch({...draft,sa:"0",sb:"21"},[]),"");
});
test("match entry waits for two pairs, but BYE needs only one", () => {
    assert.equal(canEnterMatch(0),false);
    assert.equal(canEnterMatch(1),false);
    assert.equal(canEnterMatch(2),true);
    assert.equal(canEnterMatch(0,true),false);
    assert.equal(canEnterMatch(1,true),true);
});
test("edit pair lets admin retain members but excludes other pairs' players", () => {
    const pair = { id:"pair-a", tournament_id:"event", player_a_id:"a", player_b_id:"b" };
    const opponent = { ...pair, id:"pair-b", player_a_id:"c", player_b_id:"d" };
    assert.deepEqual([...reservedPlayerIds([pair,opponent])],["a","b","c","d"]);
    assert.deepEqual([...reservedPlayerIds([pair,opponent],pair.id)],["c","d"]);
    assert.equal(isSamePair(pair,"b","a"),true);
    assert.equal(isSamePair(pair,"a","e"),false);
});
test("pair with a match or a BYE is locked", () => {
    assert.equal(isPairUsed("pair-a",[]),false);
    assert.equal(isPairUsed("pair-a",[result]),true);
    assert.equal(isPairUsed("pair-b",[result]),true);
    assert.equal(isPairUsed("pair-a",[{...result,is_bye:true,pair_b_id:null}]),true);
    assert.equal(isPairUsed("pair-c",[result]),false);
});
test("BYE is exclusive with R32 match; editing itself is allowed", () => {
    const bye = {...draft,round:"R32",bye:true,b:"",sa:"",sb:""};
    assert.equal(validateMatch(bye,[]),"");
    assert.notEqual(validateMatch(bye,[result]),"");
    assert.equal(validateMatch(bye,[result],result.id),"");
    const savedBye={...result,pair_b_id:null,score_a:null,score_b:null,is_bye:true};
    assert.notEqual(validateMatch({...draft,round:"R32"},[savedBye]),"");
    assert.notEqual(validateMatch(bye,[savedBye]),"");
    assert.equal(validateMatch({...draft,round:"R16"},[savedBye]),"");
    assert.notEqual(validateMatch({...bye,round:"R16"},[]),"");
});
test("individual points accumulate across events and ties share rank", () => {
    const rows=[row,{...row,tournament_id:"event-2",points:1,wins:0,losses:1},{...row,player_id:"b",full_name:"B",points:3},{...row,player_id:"c",full_name:"C",points:3,wins:0},{...row,player_id:"d",full_name:"D",points:1}];
    const ranked=rankPoints(rows);
    assert.deepEqual(ranked.map(r=>[r.player_id,r.points,r.rank]),[["a",3,1],["b",3,1],["c",3,3],["d",1,4]]);
    assert.equal(ranked[0].played,2);
});
test("public points exclude test events and zero-point participants", () => {
    const events = [
        { id:"event",code:"OPEN-001",name:"Open",event_date:date,created_at:date },
        { id:"test",code:"TEST-001",name:"Testing",event_date:date,created_at:date },
        { id:"event-2",code:"OPEN-002",name:"Open 2",event_date:date,created_at:date }
    ];
    const results = [
        {...row,points:2}, {...row,tournament_id:"test",points:100,wins:20},
        {...row,player_id:"b",points:0,wins:0,played:0},
        {...row,player_id:"c",tournament_id:"test",points:80},
        {...row,tournament_id:"event-2",points:3}
    ];
    assert.deepEqual(rankPublicPoints(events,results).map(p=>[p.player_id,p.points,p.rank]),[["a",5,1]]);
    assert.deepEqual(rankPublicPoints(events,results,"event").map(p=>p.points),[2]);
    assert.deepEqual(rankPublicPoints(events,results,"test"),[]);
    assert.deepEqual(rankPublicPoints(events,[results[2]]),[]);
});
test("podium does not invent places with zero points, fewer than three players, or tied rankings", () => {
    const first = {...row,player_id:"a",points:6};
    const second = {...row,player_id:"b",points:3};
    const third = {...row,player_id:"c",points:1};
    assert.deepEqual(getPointPodium([]),[]);
    assert.deepEqual(getPointPodium(rankPoints([first,second])),[]);
    assert.deepEqual(getPointPodium(rankPoints([first,second,{...third,points:0}])),[]);
    assert.deepEqual(getPointPodium(rankPoints([first,second,third])).map(p=>p.rank),[2,1,3]);
    assert.deepEqual(getPointPodium(rankPoints([first,{...second,points:6},third])),[]);
    assert.deepEqual(getPointPodium(rankPoints([first,second,third,{...third,player_id:"d"}])),[]);
});
test("point history calculates chronological cumulative scores and displays newest first",()=>{
    const events=[{id:"event",code:"OPEN-001",name:"Open",event_date:date,created_at:date},{id:"event-2",code:"OPEN-002",name:"Open 2",event_date:date,created_at:date},{id:"test",code:"test-001",name:"Test",event_date:date,created_at:date}];
    const entry={tournament_id:"event",player_id:"a",match_id:"a",side:"A",round:"Prelim",played_at:date,created_at:`${date}T10:00:00Z`,score_for:21,score_against:10,result:"win",points:2,partner_name:"Partner A",opponent_a_name:"Opponent A",opponent_b_name:"Opponent B"};
    const rows=[{...entry,match_id:"c",round:"F",result:"win",points:2,tournament_id:"event-2",created_at:`${date}T12:00:00Z`},entry,{...entry,match_id:"b",round:"SF",result:"loss",points:1,created_at:`${date}T11:00:00Z`},{...entry,match_id:"d",tournament_id:"test",points:100},{...entry,player_id:"b",points:100}];
    const result=accumulatePointHistory(events,rows,"a");
    assert.equal(result.total,5);
    assert.deepEqual(result.entries.map(e=>[e.match_id,e.runningTotal]),[["c",5],["b",3],["a",2]]);
    assert.deepEqual(result.entries.map(e=>[e.partner_name,e.opponent_a_name,e.opponent_b_name]),Array(3).fill(["Partner A","Opponent A","Opponent B"]));
    assert.equal(accumulatePointHistory(events,rows,"a","event").total,3);
    assert.deepEqual(accumulatePointHistory(events,rows,"a","test"),{total:0,entries:[]});
    assert.deepEqual(accumulatePointHistory(events,rows,"missing"),{total:0,entries:[]});
});
