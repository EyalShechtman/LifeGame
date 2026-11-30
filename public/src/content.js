/* the profiles: one per experience. Each has a few story slides, shown the same way on a phone, on the desktop title
   screen and at the poker table (stories.js). A slide is a photo (img, screen:true frames a screenshot instead of
   cropping it), a clip (video: plays to its end), or neither (a plain coloured slide). Then kick, title, body (may use
   <b>), an optional big number and an optional link. */
const S = 'assets/cards/s/';
export const PLAYERS = [
  { id:'arkero', name:'Arkero', rank:'A', suit:'♠', short:'AI agents and a sponsorship CRM for pro football clubs. My day job.',
    when:'Feb 2026 – now', avatar:S + 'arkero-3.jpg', tint:'#1d3a2a',
    slides:[
      { img:S + 'arkero-1.jpg', pos:'center 30%', kick:'Founding engineer · Feb 2026 – now', title:'Second engineering hire at Arkero, building AI software for pro football clubs.', body:'A $6M seed-stage startup with <b>5 clubs live and 2 MLS pilots</b>. I build the features, then work on site with clubs to change how they run.', link:['https://arkero.ai', 'arkero.ai'] },
      { kick:'Matchday planning and data', title:'Built matchday planning that merges Google Docs, SharePoint and Excel into one plan.', body:'It turns the merged plan into recommendations for the ops team. I also built the data warehouse behind San Diego’s season-ticket churn model, fed by ETLs from a dozen APIs.' },
      { big:'300+', kick:'Software factory', title:'PRs merged through the software factory I built.', body:'I built the first version of our software factory, wired to Linear with CI running on my own Mac Mini, plus parts of Arkero’s agent platform.' },
      { img:S + 'arkero-3.jpg', pos:'center 25%', kick:'On site in England', title:'Spent 3 weeks inside Southend and Bolton, rebuilding how each department works.', body:'Invoices and income journals now run through a Xero integration I built, saving <b>about 20 hours a week</b>. Matchday menus and dietary-requirement emails are automated.', link:['https://www.arkero.ai/case-studies/southend', 'Southend case study'] },
      { kick:'Stadium operations at Southend', title:'Built Southend’s repair workflow: staff report on WhatsApp, agents handle the contractors.', body:'Repairs are tracked in an ERP I built for the club. An agent emails contractors from the GM’s inbox for quotes, picks the best fit and sends approvals to the team.' },
      { img:S + 'arkero-2.jpg', big:'80% → 95%', kick:'Arkero Commercial', title:'Built an AI sponsorship CRM from discovery to launch.', body:'It reads every meeting and email, keeps itself up to date, and drafts follow-ups, decks and contracts. Southend went from selling 80% of its sponsorship inventory to 95%. Before, they couldn’t see what was left.' },
      { kick:'Commercial wins', title:'Cambridge United and Djurgården signed because of the CRM.', body:'I spent 2 weeks on site at Cambridge and I’m the sole owner of every European club account.', link:['https://www.linkedin.com/feed/update/urn:li:activity:7497756019599601664/', 'The Bolton post'] }
    ],
    look:{fur:'#8b5a2b', hat:'#16161a', vest:'#15171d', shirt:'#f7f5f0', pants:'#15171d'} },
  { id:'chewy', name:'Chewy', rank:'K', suit:'♣', short:'Software engineer on the data platform. 3rd of 200 at the internal hackathon.',
    when:'Jun 2025 – Feb 2026', avatar:S + 'chewy-1.jpg', tint:'#14275a',
    slides:[
      { img:S + 'chewy-1.jpg', kick:'Software engineer · Bellevue', title:'Chewy.', body:'Software engineer on the data platform, before Arkero.' },
      { big:'40,000', kick:'The COO’s dashboard', title:'Orders a day, each one explained.', body:'Why every order went to its fulfillment center, and whether that was right. I moved it from local scripts and Excel to SNS, SQS and Dockerized Lambda across AWS accounts, all in Terraform. I also fixed database performance and made order imports 30% faster.' },
      { big:'3rd of 200', kick:'AI workflows for the BI team', title:'At the internal hackathon.', body:'I led a team of 3 on an Airflow framework that runs 11 automated BI workflows, including the monthly business review. It went into production on 2 teams.' }
    ],
    look:{fur:'#c9a27a', hat:'#0d2a6b', vest:'#1c49c2', shirt:'#f5f6fa', pants:'#13234a'} },
  { id:'hackathons', name:'Hackathons', rank:'Q', suit:'♥', short:'1st at Google DeepMind × YC, 4th at OpenAI’s GPT-5 hackathon, a win at Vercept, OpenStylist at Meta.',
    when:'2025', avatar:S + 'hack-2.jpg', tint:'#4a1a22',
    slides:[
      { img:S + 'hack-2.jpg', pos:'center 35%', kick:'Google DeepMind × YC · Oct 2025', title:'1st of 95 teams.', body:'400 people. BeamBell: AI phone agents that call around and gather competitive intel. It won us a YC interview.', link:['https://beambell.com', 'beambell.com'] },
      { img:S + 'hack-1.jpg', kick:'OpenAI GPT-5 hackathon · Aug 2025', title:'4th of 100 teams.', body:'Dress2Impress, demoed on stage. OpenAI then invited us to its first-ever builder lounge to present it to the CPO.', link:['https://youtu.be/s8o59vPj6kY', 'Watch the demo'] },
      { kick:'Vercept · Aug 2025', title:'Won.', body:'A computer-use agent that fills out Workday applications and does your taxes.' },
      { video:{ src:'assets/demos/openstylist.mp4', poster:'assets/demos/openstylist.jpg' }, kick:'Meta hackathon · Jun 2025', title:'OpenStylist.', body:'Plans your outfits and puts you in the real products. <b>200k views</b> on Reddit, 85 GitHub stars.', link:['https://www.reddit.com/r/vibecoding/comments/1llzipu/i_used_ai_to_build_an_ai_stylist_in_24_hours_and/', 'Watch it on Reddit'] }
    ],
    look:{fur:'#d9b48a', hat:'#1d1a14', vest:'#6a4a1a', shirt:'#f7f2e8', pants:'#2a2218'} },
  { id:'pictur', name:'Pictur.ai', rank:'J', suit:'♦', short:'An AI image studio: 45+ tools, built solo.',
    when:'Aug 2025', avatar:S + 'pictur-1.jpg', cardAvatar:true, tint:'#3a1730',
    slides:[
      { img:S + 'pictur-1.jpg', screen:true, kick:'Built solo', title:'Pictur.ai.', body:'Built the week Nano Banana came out: 45+ AI image tools in one place, plus an iPhone app. <b>2,200+ images</b> made.' },
      { img:S + 'pictur-2.jpg', screen:true, big:'$1,000', kick:'My first real production app', title:'It made money.', body:'2,200+ images later, it made $1,000. <b>I spent most of it on API credits.</b>', link:['https://pictur.ai', 'pictur.ai'] }
    ],
    look:{fur:'#efe9de', hat:'#2a1015', vest:'#5e1626', shirt:'#f6f1e7', pants:'#5e1626'} },
  { id:'panenka', name:'Panenka', rank:'10', suit:'♠', short:'A daily football quiz where every answer is a penalty.',
    when:'2026', avatar:S + 'panenka-1.jpg', tint:'#0f3a24',
    slides:[
      { video:{ src:'assets/stories/panenka-promo.mp4', poster:'assets/stories/panenka-promo.jpg', full:true } },
      { img:S + 'panenka-2.jpg', screen:true, big:'~200', kick:'Panenka', title:'Games a day.', body:'I made a daily football quiz for my friends, and they got hooked. The rarer your right answer, the better your penalty. Just for fun: no revenue yet.', link:['https://dailypanenka.com', 'dailypanenka.com'] }
    ],
    look:{fur:'#8d9096', hat:'#161b26', vest:'#1b2b48', shirt:'#f4f2ee', pants:'#1b2b48'} },
  { id:'esec', name:'ESEC', rank:'9', suit:'♥', short:'Founded UW’s startup club (started as the TAMID chapter): 80+ members, ~20 speaker nights.',
    when:'2025 – 2026', avatar:'assets/stories/esec-logo.png', avatarFit:true, tint:'#0e2a3a',
    slides:[
      { img:'assets/stories/tlv.jpg', kick:'Founder & president', title:'I started UW’s startup club.', body:'It began as UW’s TAMID chapter, then became ESEC: a bridge from UW to the Seattle and Israeli startup scenes. <b>80+ members</b> when I handed it off.', link:['https://www.esecuw.org', 'esecuw.org'] },
      { big:'~20', kick:'Speaker nights', title:'Founders, CEOs and VCs.', body:'Including Bob Muglia (ex-CEO, Snowflake), Oren Etzioni (AI2) and Greg Gottesman (Pioneer Square Labs). I also ran an internship program placing members at Israeli companies.' },
      { big:'250+', kick:'Zero to One · Apr 2026', title:'People at our startup-a-thon.', body:'Two days, 40 teams, $5.7K in prizes from Anthropic, AI2 and others. And Blitz, the texting tool I built to reach our members, now used by 7 student orgs and the City of Medina.', link:['https://www.instagram.com/esec_uw/', 'Instagram'] }
    ],
    look:{fur:'#c98b4f', hat:'#0c1f18', vest:'#0f3d2e', shirt:'#f5f0e6', pants:'#0f3d2e'} },
  { id:'vid', name:'VidUnderstand', rank:'8', suit:'♣', short:'Search hours of video for the moment you need.',
    when:'Oct – Nov 2025', avatar:'assets/demos/vidunderstand.jpg', cardAvatar:true, tint:'#2a1f3a',
    slides:[
      { video:{ src:'assets/demos/vidunderstand.mp4', poster:'assets/demos/vidunderstand.jpg' }, kick:'VidUnderstand', title:'Search video by what happened in it.', body:'Hours of footage, straight to the moment you need.', link:['https://youtu.be/LovM-rcPZ-I?t=116', 'Keep watching on YouTube'] },
      { img:S + 'vid-2.jpg', screen:true, kick:'Open source', title:'Rust and Gemini.', body:'A Rust backend does the heavy lifting, Gemini does the watching, and a Next.js front end ties it together.', link:['https://github.com/EyalShechtman/open-ai-video-understanding', 'Code on GitHub'] }
    ],
    look:{fur:'#e0bd86', hat:'#201a26', vest:'#3d2b4e', shirt:'#f6f2ea', pants:'#3d2b4e'} }
];
export const DEALER_LOOK = {fur:'#a87443', hat:'#121212', vest:'#101012', shirt:'#fbfaf6', pants:'#101012'};
export const DOG_LOOK = {fur:'#ddb683', hat:'#6b4226', vest:'#4c5631', shirt:'#e7d8b8', pants:'#4a5230'};
export const CHAPTERS = {
  projects:{ rank:'A', suit:'♦', kick:'Behind the flag', title:'The projects', body:'Every player at the table is a chapter of my work. Sit in the empty chair and tap a player for their stories, or read the whole hand here.', grid:PLAYERS.map(p => [p.name, p.short]).concat([['Also built', 'mdxx · AWS Hack Day · RoamRich (DubHacks) · Sammamish Pickleball app · VideoArchive · AutomatedAds · ArtistOS · Casca'], ['All the code', 'https://github.com/EyalShechtman']]) },
  soccer:{ rank:'10', suit:'♣', kick:'Chapter · The pitch', title:'The soccer years', body:'Most of my weekends growing up were spent on a pitch: club soccer in the ECNL with Crossfire, then the UPSL with Bellevue Athletic FC, and my high school team. The album on the wall has the photos. The TV has the highlights.', grid:[['ECNL','Crossfire'],['UPSL','Bellevue Athletic FC'],['Number','12'],['Highlights','https://www.youtube.com/@eyalshechtman7050']] },
  contact:{ rank:'J', suit:'♥', kick:'Cards on the table', title:'Let’s talk', body:'Here’s where to find me.', grid:[['Email','mailto:eyal.shechtman@gmail.com'],['LinkedIn','https://www.linkedin.com/in/eyal-shechtman'],['X','https://x.com/eyal_shechtman'],['GitHub','https://github.com/EyalShechtman'],['YouTube','https://www.youtube.com/@eyalshechtman7050'],['Chess.com','https://www.chess.com/member/EyalShechtman12']] }
};
