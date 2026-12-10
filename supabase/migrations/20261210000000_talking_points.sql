-- Talking points: how to explain each package bullet and the ad spend rules. Edited in HQ.
create table if not exists public.talking_points (
  id uuid primary key default gen_random_uuid(),
  section text not null,
  title text not null,
  body text,
  position int not null default 0,
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.talking_points enable row level security;
drop policy if exists team_all on public.talking_points;
create policy team_all on public.talking_points for all using (is_team()) with check (is_team());

insert into public.talking_points (section, title, position, body) values
('The pitch', 'What Storygrain is', 10, $t$**Say it:** "We're the marketing team for businesses that don't have one. Every month we plan, shoot and deliver finished video, photo and social content, so you show up consistently without having to think about it."$t$),
('The pitch', 'How the three levels differ', 20, $t$**Say it:** "The real difference is who does the posting. Starter, you post. Standard, we post for you. Full, we run it, including ads, campaigns and reporting."

- All three are monthly, with a three-month starting commitment.
- Fit them to a package first. Don't lead with add-ons.$t$),

('Starter: $2,000/mo (you post)', '2-hour monthly shoot', 110, $t$**Say it:** "Once a month we come to you for two hours and capture everything for the month in one session."

- Planned ahead, usually one location.
- Extra time is $200 an hour.$t$),
('Starter: $2,000/mo (you post)', '6 short-form videos', 120, $t$**Say it:** "Six finished vertical videos, edited and captioned, ready for Reels, TikTok and Shorts."

- One revision round each.
- Extra edits are $150 each for package partners.$t$),
('Starter: $2,000/mo (you post)', '15 edited photos', 130, $t$**Say it:** "Fifteen professionally edited photos you can use for posts, your website or ads."$t$),
('Starter: $2,000/mo (you post)', 'Scripts and shot list', 140, $t$**Say it:** "We plan every shoot with you. If a video needs a script, we write it. If it's your story or a day in the life, we keep it natural and come with a shot list so nothing gets missed. We bring the ideas too, whether that's a trend worth jumping on or something original."$t$),
('Starter: $2,000/mo (you post)', 'Captions for every post', 150, $t$**Say it:** "We write the caption for every piece, in your voice."$t$),
('Starter: $2,000/mo (you post)', 'Suggested post dates', 160, $t$**Say it:** "We give you a simple schedule of what to post when, so the month is spread out instead of dumped all at once."$t$),
('Starter: $2,000/mo (you post)', 'Delivered ready to post', 170, $t$**Say it:** "Everything lands in a shared folder by the 1st. You open it and post."$t$),

('Standard: $3,500/mo (we post for you)', '4-hour monthly shoot', 210, $t$**Say it:** "Twice the shoot time, which means more variety: more locations, more people, more of your work on camera."$t$),
('Standard: $3,500/mo (we post for you)', '10 short-form videos, 30 edited photos', 220, $t$**Say it:** "Enough to keep your feed active a few times a week, all month."$t$),
('Standard: $3,500/mo (we post for you)', 'Monthly content calendar', 230, $t$**Say it:** "You get a calendar showing exactly what goes out and when. You approve it, then we handle the rest."$t$),
('Standard: $3,500/mo (we post for you)', 'Monthly planning call', 240, $t$**Say it:** "Once a month we talk through what's coming up, like promotions, events or a new service, so the content matches what's happening in your business."$t$),
('Standard: $3,500/mo (we post for you)', 'Scheduled and published to Instagram and Facebook', 250, $t$**Say it:** "We post it for you. You don't touch it."

- Replying to comments and DMs is not included. That's community management, a separate service.$t$),

('Full: $6,000/mo (we run it)', '6 to 8-hour monthly shoot', 310, $t$**Say it:** "Basically a full production day every month."

- Covers the Omaha metro. Shoots outside the Omaha metro are quoted separately.$t$),
('Full: $6,000/mo (we run it)', 'Videos scoped to your monthly plan', 320, $t$**Say it:** "We don't promise a fixed number, because one month might be a lot of quick clips and another might be fewer, bigger pieces like a customer story. We plan it with you each month based on what the campaign needs."$t$),
('Full: $6,000/mo (we run it)', 'Full photo library', 330, $t$**Say it:** "Every usable photo from the shoot, edited. Not just a handful."$t$),
('Full: $6,000/mo (we run it)', 'Quarterly campaign planning', 340, $t$**Say it:** "Every three months we sit down with you and pick one or two big pushes for the next quarter. Each one gets a clear goal, the content we'll make for it and the ads behind it. Then every month's shoot and posts are built around that plan."

- One planning meeting per quarter, about an hour.
- Produces a one-page plan: goal, audience, content, ads and how we'll measure it.$t$),
('Full: $6,000/mo (we run it)', 'Meta and Instagram ad management', 350, $t$**Say it:** "We run your Facebook and Instagram ads using the content we shoot for you."

- See the Ad spend section for exactly what's included and where a percentage kicks in.$t$),
('Full: $6,000/mo (we run it)', 'Monthly performance review', 360, $t$**Say it:** "Once a month we show you what worked: what got views, what turned into calls or quote requests, and what the ads cost per lead. Then we tell you what we're changing next month because of it."

- A short report plus a 20 to 30-minute walkthrough, often part of the monthly planning call.
- Ends with two or three specific changes for next month.$t$),
('Full: $6,000/mo (we run it)', 'Ongoing communications counsel', 370, $t$**Say it:** "You get us as your marketing brain, not just a production crew. Anything comms-related between shoots, like how to word an announcement, handling a bad review or whether to sponsor an event, text or email us and we'll help you think it through."

- Included: advice, feedback and quick reviews of things they wrote.
- Not included: writing big pieces from scratch (press releases, brochures, website copy). Those are quoted.$t$),

('Every partnership', 'Delivery by the 1st and fixed deliverables', 410, $t$**Say it:** "You always know what you're getting and when. Everything for the month is delivered by the 1st."$t$),
('Every partnership', 'One revision round per piece', 420, $t$**Say it:** "Each piece gets a round of changes. We agree on the plan before we shoot, so we rarely need more."$t$),
('Every partnership', 'You own every file', 430, $t$**Say it:** "Everything we make is yours to keep and use anywhere, even if we stop working together."$t$),
('Every partnership', 'Three-month initial commitment', 440, $t$**Say it:** "Consistent content takes a couple of months to build momentum, so we start with three months to give it a real shot."$t$),

('Ad spend', 'What ad management includes', 510, $t$- Facebook and Instagram (Meta) only.
- Setting up the campaigns, using our shoot footage as the ads, targeting, a weekly check and adjustments, and the monthly report.
- Up to 3 campaigns running at once.$t$),
('Ad spend', 'Who pays for the ads', 520, $t$**Say it:** "Your ad budget is separate from the package and goes straight to Meta on your card, in your own ad account. We never hold your money, and you own the account and all its history."$t$),
('Ad spend', 'When a percentage kicks in', 530, $t$**Say it:** "Managing up to $3,000 a month in ad spend is included. Past that, we add 15% of the spend above $3,000, because bigger budgets take more work to manage well."

- $5,000 a month in spend: $300 extra.
- $10,000 a month in spend: $1,050 extra.
- Agencies commonly charge somewhere around 10 to 20% of spend, so 15% is middle of the road.$t$),
('Ad spend', 'Recommended ad spend: $1,000/mo', 540, $t$**Say it:** "We recommend about $1,000 a month in ad spend. Smaller budgets work for boosting posts so more people see them, but ads that bring in calls and quote requests need about $1,000 to work."$t$),
('Ad spend', 'Google, LinkedIn and TikTok ads', 550, $t$**Say it:** "Our package covers Facebook and Instagram. Google, LinkedIn or TikTok ads are quoted separately."$t$),

('Not included and add-ons', 'Not included in packages', 610, $t$- Paid ad spend
- Community management (replying to comments and messages)
- SEO and website work
- Shoots outside the Omaha metro (not on the printed packages, so mention it up front)$t$),
('Not included and add-ons', 'Add-ons for package partners', 620, $t$**Say it:** "Once you're a partner, extras come at a discount."

- Additional short-form video edit: $150
- Long-form video edit (2 to 5 min): $750
- Additional on-location shoot: $200/hr
- Quoted per project: websites, logos and brand identity, print design, event coverage and brand films.$t$);
