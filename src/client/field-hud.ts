// Original pixel miniatures. Built once with the game, no image request, font or emoji.
const art = {
 bag:["    ++++    ","   +....+   ","  ########  "," #++++++++# "," #+++++::+# "," #==++++==# "," #==####==# "," #++#oo#++# "," #++#oo#++# "," #++####++# "," #++++++++# ","  ########  "],
 explore:["     ++     ","   ##++##   ","  #******#  "," #***oo**+# "," #***oo*+*# ","+#**o++++*#+","+#*++++o**#+"," #*+*++***# "," #+**++***# ","  #******#  ","   ##++##   ","     ++     "],
 chat:["            ","  ######### "," #********# "," #*ooo****# "," #********# "," #*ooooo**# "," #****####  ","  #*##:::#  ","  ##*::::#  ","    ####:#  ","        ##  ","            "],
 menu:["            ","  ########  "," #++++++++# "," #+oo++oo+# "," #+oo++oo+# "," #++++++++# "," #++++++++# "," #+oo++oo+# "," #+oo++oo+# "," #++++++++# ","  ########  ","            "],
 attack:["         oo#","        oo.#","       oo.# ","      oo.#  ","  +  oo.#   ","  ++oo.#    ","   +++#     ","   #+++     ","  #+# ++    "," #+#        "," +#         ","            "],
 cast:["      .     ","      o     ","  +  ooo  + ","    oo+oo   "," .ooo+++ooo.","    oo+oo   ","  +  ooo  + ","    #+o     ","   #+#.     ","  #+#       "," +#+        ","            "],
 dash:["       ooo  ","   .. #++o# ","  +   #++o# ","   ###**##  "," ..#****+#  ","  #*#**+#   ","  #+#####   ","   #+o# +#  ","  + #oo##   ","   #+++##   ","  #+##      ","            "],
 interact:["     +#     ","     o#     ","     o#     ","     o##+#  ","   # o+o+o# ","  #o#ooo+o# ","   #ooooo+# ","    #ooo+#  ","    #+++#   ","    #####   ","            ","            "],
 social:["            ","   ooo  ++  ","  #ooo# ++# ","  #o+o# ++# ","   +#+  +#  ","  #***##::# "," #*****#:::#","#******#:::#","#**+++**##:#"," ########## ","            ","            "],
 trade:["            ","     .      "," +++++o     ","  ####o#    ","     o#     ","            ","     *      ","   #*####   ","    **+++++ ","     *      ","            ","            "],
 market:["     ##     ","  #++oo++#  ","  #o+oo+o#  "," #o++oo++o# ","#oo++oo++oo#"," ##*###*### ","  #* :  *#  ","  #* :: *#  ","  #*====*#  "," #++++++++# "," ########## ","            "],
 bounty:["  ++++++++  "," #oooooooo# "," #o:=ooo+o# "," #o==ooo+o# "," #oooooooo# "," #o+==+++o# "," #oooooooo# "," #o++o:+oo# "," #o++o:oo+# "," #o+ooo++#  "," #oooo++#   ","  ######    "],
 travel:["            ","    **o     ","   **.oo    ","  **.++oo   ","  **++++o   ","  ***+++o   ","   **++o    ","    **o     ","  #===++#   "," #+++oo++#  ","  ########  ","            "],
 help:["            "," ####  #### ","#++oo##oo++#","#+++o##o+++#","#oo+o##o+oo#","#+++o##o+++#","#o++o##o+oo#","#+++o##o+++#","##++o##o++##","  ###++###  ","            ","            "],
} as const;
const colors:Record<string,string>={"#":"#263b35","+":"#dec089",".":"#d4e4d4","=":"#815b45",":":"#b47556","*":"#8fc7a2","o":"#ffeed0"};
function stamp(key:keyof typeof art) {
 const ns="http://www.w3.org/2000/svg";
 const svg=document.createElementNS(ns,"svg");svg.setAttribute("viewBox","0 0 12 12");svg.setAttribute("aria-hidden","true");svg.setAttribute("focusable","false");svg.setAttribute("shape-rendering","crispEdges");svg.classList.add("pixel-sigil");
 const paths=new Map<string,string>();art[key].forEach((row,y)=>{for(let x=0;x<row.length;x++){const c=row[x];if(c!==" ")paths.set(c,(paths.get(c)||"")+"M"+x+" "+y+"h1v1h-1z");}});
 for(const [c,d] of paths){const path=document.createElementNS(ns,"path");path.setAttribute("d",d);path.setAttribute("fill",colors[c]);svg.append(path);}return svg;
}
export function decorateField(){
 for(const [sel,id] of [['#dock [data-open="inventory"]',"bag"],['#dock [data-open="social"]',"social"],['#dock [data-open="trade"]',"trade"],['#dock [data-open="market"]',"market"],['#dock [data-open="bounty"]',"bounty"],['#dock [data-open="travel"]',"travel"],['#topRight [data-open="help"]',"help"],["#packQuick","bag"],["#journeyQuick","explore"],["#journeyDesk","explore"],["#chatToggle","chat"],["#menuToggle","menu"],['[data-action="attack"]',"attack"],['[data-action="cast"]',"cast"],['[data-action="dash"]',"dash"],['[data-action="interact"]',"interact"]] as const){
   const b=document.querySelector(sel);if(b&&!b.querySelector("svg"))b.prepend(stamp(id));
 }
}
type Line = {channel:"世界"|"队伍"|"私聊";who:string;text:string;unread:boolean};
export function createFieldChat(){
 const elem=(id:string)=>document.getElementById(id)!;
 let lines:Line[]=[];let collapsed=false, count=0, teamCount=0, partyId="";
 let opened=false;
 function draw(){
   const peek=elem("chatPeek"),list=elem("peekRows"),badge=elem("chatUnread");
   // Never echo private contents over gameplay. The opened chat remains unchanged.
   const parts=lines.slice(-3).map(m=>{
     const row=document.createElement("span"),ch=document.createElement("b"),s=document.createElement("span");
     row.className="peek-row";row.dataset.channel=m.channel;ch.textContent=m.channel;s.textContent=m.who+"："+m.text;
     row.append(ch,s);return row;
   });
   list.replaceChildren(...parts);peek.hidden=!lines.length||collapsed;peek.dataset.new=count?"yes":"no";badge.textContent=count>99?"99+":String(count);badge.hidden=!count;
   elem("chatToggle").setAttribute("aria-label",count?"聊天，"+count+"条未读":"聊天");
   const setting=elem("peekSetting");setting.setAttribute("aria-pressed",String(!collapsed));setting.textContent="战场预览："+(collapsed?"关":"开");
 }
 function toggle(x:boolean){collapsed=x;draw();}
 return {
   bind(open:()=>void){elem("peekOpen").onclick=open;elem("peekFold").onclick=()=>{toggle(true);elem("chatToggle").focus({preventScroll:true});};elem("peekSetting").onclick=()=>toggle(!collapsed);draw();},
   open(value:boolean){opened=value;if(value){count=teamCount=0;for(const line of lines)line.unread=false;}draw();},
   reset(){lines=[];count=teamCount=0;partyId="";opened=collapsed=false;draw();},
   party(id:string){if(id===partyId)return;partyId=id;lines=lines.filter(l=>l.channel!=="队伍");count=Math.max(0,count-teamCount);teamCount=0;draw();},
   append(m:{from?:string;text?:string;private?:boolean;system?:boolean;channel?:string;to?:string},self:string|null,coarse:boolean){
     if(!self||m.system||typeof m.from!=="string"||typeof m.text!=="string")return;
     if(m.private&&m.to!==self)return;
     if(m.channel==="party"&&!partyId)return;
     const channel=m.private?"私聊":m.channel==="party"?"队伍":"世界";
     const unread=coarse&&!opened&&m.from!==self;
     if(unread){count++;if(channel==="队伍")teamCount++;}
     lines.push({channel,who:m.from,text:m.private?"发来一条私聊":m.text,unread});if(lines.length>3)lines.shift();
     draw();
   },
 };
}
