import { getPoints, type EventRow, type PointHistoryRow, type PointsRow, type Round } from "@/lib/tournament";

// Local-only demonstration; never written to Supabase.
const names = ["Adit", "Bima", "Xavier", "Yoga", "Nina", "Raka"];
const events: EventRow[] = [
    {id:"demo-1",code:"DEMO-OPEN-01",name:"Simulasi Open",event_date:"2026-12-20",created_at:"2026-12-20"},
    {id:"demo-2",code:"DEMO-OPEN-02",name:"Simulasi Invitational",event_date:"2026-12-27",created_at:"2026-12-27"},
];
const history: PointHistoryRow[] = [];
let sequence = 0;
function match(event: EventRow, round: Round, a: number[], b: number[], sa: number | null, sb: number | null) {
    const id = `demo-match-${++sequence}`;
    const time = `${event.event_date}T${String(8+sequence).padStart(2,"0")}:00:00Z`;
    for (const [side, team, opponents, own, other] of [["A",a,b,sa,sb],["B",b,a,sb,sa]] as const) {
        const result = !b.length?"bye":Number(own)>Number(other)?"win":"loss";
        for (const player of team) {
            const partner = team.find(member=>member!==player);
            history.push({
                tournament_id:event.id,player_id:`demo-player-${player}`,match_id:id,side,round,
                played_at:event.event_date,created_at:time,score_for:own,score_against:other,result,
                points:getPoints(result!=="loss"),partner_name:partner===undefined?null:names[partner],
                opponent_a_name:names[opponents[0]]??null,opponent_b_name:names[opponents[1]]??null,
            });
        }
    }
}
match(events[0],"Prelim",[0,1],[2,3],21,18);
match(events[0],"SF",[0,1],[4,5],21,15);
match(events[0],"F",[0,1],[2,3],17,21);
match(events[1],"R32",[0,3],[],null,null);
match(events[1],"SF",[0,3],[1,5],21,19);
match(events[1],"F",[0,3],[2,4],18,21);

const rows: PointsRow[] = events.flatMap(event=>names.map((name,index)=>{
    const player_id = `demo-player-${index}`;
    const results = history.filter(row=>row.player_id===player_id && row.tournament_id===event.id);
    return {tournament_id:event.id,player_id,full_name:name,alternate_name:null,username:player_id,
        played:results.filter(row=>row.result!=="bye").length,wins:results.filter(row=>row.result==="win").length,
        losses:results.filter(row=>row.result==="loss").length,byes:results.filter(row=>row.result==="bye").length,
        points:results.reduce((total,row)=>total+row.points,0)};
}));
export const previewData = {events,rows,history};
