/* Shared portfolio stories. Every entry has a photo, screenshot or video. */
const S = 'assets/cards/s/';
export const PLAYERS = [
  { id:'arkero', name:'Arkero', rank:'A', suit:'♠', short:'AI agents and a sponsorship CRM for pro football clubs.',
    when:'Jan 2026 – now', avatar:S + 'arkero-3.jpg',
    slides:[
      { img:S + 'arkero-1.jpg', kick:"Founding engineer · Since January 2026", title:"Software for football clubs", details:"I built the warehouse behind San Diego’s season-ticket churn model, pulling data from a dozen APIs. I also connected Linear to our development workflow. More than 300 pull requests went through it.", body:"I joined Arkero as the second engineering hire. I worked with club staff to bring matchday plans from Google Docs, SharePoint and Excel into one place.", alt:"Eyal standing in the stands overlooking the pitch", link:['https://arkero.ai', 'Visit Arkero'] },
      { img:S + 'arkero-3.jpg', kick:"Southend and Bolton", title:"Three weeks on site in England", body:"My Xero integration saved staff about 20 hours a week on invoices and journal entries. At Southend, staff can also report stadium repairs through WhatsApp.", alt:"Eyal outside the Devonshire in England", link:['https://www.arkero.ai/case-studies/southend', 'Southend case study'] },
      { img:S + 'arkero-2.jpg', kick:"Southend", title:"Tracking sponsorship sales", details:"The CRM drafts follow-up emails, presentations and contracts. Cambridge United signed up, and I spent two weeks working on site with the club.", body:"I helped build a CRM that tracks open sponsorships using meetings and emails. Southend went from selling 80% of its inventory to 95%.", alt:"A view of a football match from the stands" },
    ],
    look:{fur:'#8b5a2b', hat:'#16161a', vest:'#15171d', shirt:'#f7f5f0', pants:'#15171d'} },
  { id:'chewy', name:'Chewy', rank:'K', suit:'♣', short:'Software engineer on the data platform. 3rd of 200 at the internal hackathon.',
    when:'Apr 2025 – Dec 2025', avatar:S + 'chewy-1.jpg',
    slides:[
      { img:S + 'chewy-1.jpg', kick:"April 2025 – December 2025", title:"Order routing at Chewy", details:"The dashboard used SNS, SQS and Lambda across AWS accounts. I also led a team of three at Chewy’s hackathon. We placed third, and two teams adopted our Airflow tool for 11 reporting workflows.", body:"I moved an order routing dashboard from spreadsheets to AWS. It showed why each of 40,000 daily orders went to a particular warehouse. I also made order imports 30% faster.", alt:"Chewy hackathon team holding award signs" },
    ],
    look:{fur:'#c9a27a', hat:'#19263a', vest:'#2d4360', shirt:'#f5f6fa', pants:'#13234a'} },
  { id:'hackathons', name:'Hackathons', rank:'Q', suit:'♥', short:'1st at Google DeepMind × YC, 4th at OpenAI’s GPT-5 hackathon, a win at Vercept, OpenStylist at Meta.',
    when:'2025', avatar:S + 'hack-2.jpg',
    slides:[
      { img:S + 'hack-2.jpg', kick:"Google DeepMind × YC · First place", title:"BeamBell", body:"We built AI phone agents that gather competitive research. The project earned us an interview with Y Combinator.", alt:"The BeamBell team posing together after the event", link:['https://beambell.com', 'Visit BeamBell'] },
      { img:S + 'hack-1.jpg', kick:"OpenAI GPT-5 hackathon · Fourth place", title:"Dress2Impress", details:"OpenAI invited us back to present the game to its chief product officer. At Vercept’s hackathon, we won with an agent that could navigate job applications and tax forms.", body:"We built a fashion game in 24 hours. Players create an avatar from a webcam photo and race to put together an outfit. We presented it at OpenAI.", alt:"The team presenting Dress2Impress on stage", link:['https://youtu.be/s8o59vPj6kY', 'Watch the demo'] },
      { video:{ src:'assets/demos/openstylist.mp4', poster:'assets/demos/openstylist.jpg' }, kick:"Meta hackathon", title:"OpenStylist", body:"We built an open-source stylist that turns a description into a mood board, finds products and shows them on a photo of you.", alt:"OpenStylist showing outfits and product recommendations", link:['https://www.reddit.com/r/vibecoding/comments/1llzipu/i_used_ai_to_build_an_ai_stylist_in_24_hours_and/', 'Watch it on Reddit'] }
    ],
    look:{fur:'#d9b48a', hat:'#1d1a14', vest:'#6a4a1a', shirt:'#f7f2e8', pants:'#2a2218'} },
  { id:'pictur', name:'Pictur.ai', rank:'J', suit:'♦', short:'An AI image studio: 45+ tools, built solo.',
    when:'2025', avatar:S + 'pictur-1.jpg', cardAvatar:true,
    slides:[
      { img:S + 'pictur-1.jpg', kick:"Independent project", title:"Building Pictur.ai", body:"I built a photo editor for the web and iPhone with over 45 tools. People used it to make over 2,200 images.", alt:"Pictur mobile editor with a photo and a prompt field" },
      { img:S + 'pictur-2.jpg', kick:"Running Pictur.ai", title:"Revenue and API costs", body:"The app brought in $1,000. Most of it went toward the image generation APIs.", alt:"Pictur’s web gallery of photo editing tools", link:['https://app.pictur.ai/', 'Open Pictur'] }
    ],
    look:{fur:'#efe9de', hat:'#2a1015', vest:'#5e1626', shirt:'#f6f1e7', pants:'#5e1626'} },
  { id:'panenka', name:'Panenka', rank:'10', suit:'♠', short:'A daily football quiz where every answer is a penalty.',
    when:'2026', avatar:'assets/soccer/dribble.jpg',
    slides:[
      { img:'assets/soccer/dribble.jpg', kick:"Side project", title:"Panenka", body:"I played for Bellevue Athletic FC. I also made a daily football quiz for my friends. Each correct answer earns a penalty kick. The fewer people who gave the same answer, the better your chances of scoring.", alt:"Eyal on the ball for Bellevue Athletic FC" },
      { img:S + 'panenka-2.jpg', kick:"Panenka", title:"Around 200 games a day", body:"Everyone gets the same question each day. You can play a round in your browser.", alt:"Panenka showing a goalkeeper waiting for the penalty", link:['https://dailypanenka.com', 'Play Panenka'] }
    ],
    look:{fur:'#8d9096', hat:'#161b26', vest:'#1b2b48', shirt:'#f4f2ee', pants:'#1b2b48'} },
  { id:'esec', name:'ESEC', rank:'9', suit:'♥', short:'Founded UW’s startup club (started as the TAMID chapter): 80+ members, ~20 speaker nights.',
    when:'2024–2026', avatar:'assets/stories/esec-logo.png', avatarFit:true,
    slides:[
      { img:'assets/stories/tlv.jpg', kick:"University of Washington", title:"Starting a student group", details:"We hosted about 20 talks and ran an internship program. Our two-day event, Zero to One, drew more than 250 people. Seven student groups and the City of Medina use Blitz, the messaging tool I built for our members.", body:"I founded the UW chapter of TAMID, which became ESEC. We connected students with founders in Seattle and Israel. The group had over 80 members when I handed it off.", alt:"The Tel Aviv waterfront and skyline", link:['https://www.esecuw.org', 'Visit ESEC'] },
    ],
    look:{fur:'#c98b4f', hat:'#0c1f18', vest:'#0f3d2e', shirt:'#f5f0e6', pants:'#0f3d2e'} },
  { id:'vid', name:'VidUnderstand', rank:'8', suit:'♣', short:'Search hours of video for the moment you need.',
    when:'Oct – Nov 2025', avatar:'assets/demos/vidunderstand.jpg', cardAvatar:true,
    slides:[
      { video:{ src:'assets/demos/vidunderstand.mp4', poster:'assets/demos/vidunderstand.jpg' }, kick:"Video search", title:"Finding a scene in hours of footage", body:"I built VidUnderstand to search footage by describing what happens on screen. The results take you to the matching moment.", alt:"VidUnderstand searching footage for a specific moment", link:['https://youtu.be/LovM-rcPZ-I?t=116', 'Keep watching on YouTube'] },
      { img:S + 'vid-2.jpg', kick:"Open source", title:"Inside VidUnderstand", body:"I used Rust to process the video, Gemini to describe the scenes and Next.js to build the search interface.", alt:"The open-source VidUnderstand repository on GitHub", link:['https://github.com/EyalShechtman/open-ai-video-understanding', 'Code on GitHub'] }
    ],
    look:{fur:'#e0bd86', hat:'#201a26', vest:'#3d2b4e', shirt:'#f6f2ea', pants:'#3d2b4e'} }
];
export const DEALER_LOOK = {fur:'#a87443', hat:'#121212', vest:'#101012', shirt:'#fbfaf6', pants:'#101012'};
export const DOG_LOOK = {fur:'#ddb683', hat:'#6b4226', vest:'#4c5631', shirt:'#e7d8b8', pants:'#4a5230'};
export const CHAPTERS = {
  projects:{ rank:'A', suit:'♦', kick:'Work and projects', title:'Selected work', body:'Choose a player at the table to see what I built.', grid:PLAYERS.map(p => [p.name, p.short]).concat([['Also built', 'mdxx · AWS Hack Day · RoamRich (DubHacks) · Sammamish Pickleball app · VideoArchive · AutomatedAds · ArtistOS · Casca'], ['All the code', 'https://github.com/EyalShechtman']]) },
  soccer:{ rank:'10', suit:'♣', kick:'Chapter · The pitch', title:'Soccer', body:'I played for Crossfire in the ECNL, Bellevue Athletic FC in the UPSL and my high school team. The album on the wall has the photos. The TV has the highlights.', grid:[['ECNL','Crossfire'],['UPSL','Bellevue Athletic FC'],['Number','12'],['Highlights','https://www.youtube.com/@eyalshechtman7050']] },
  contact:{ rank:'J', suit:'♥', kick:'Contact', title:'Contact Eyal', body:'Here’s where to find me.', grid:[['Email','mailto:eyal.shechtman@gmail.com'],['LinkedIn','https://www.linkedin.com/in/eyal-shechtman'],['X','https://x.com/eyal_shechtman'],['GitHub','https://github.com/EyalShechtman'],['YouTube','https://www.youtube.com/@eyalshechtman7050'],['Chess.com','https://www.chess.com/member/EyalShechtman12']] }
};
