# Website Accessibility Check: a guide for website owners

You do not need to be technical to use this. It takes about ten minutes of your time, and the check then runs by itself.

## What it does
It visits your website the way a visitor would and looks for things that make a site hard or impossible to use for some people. For example, someone who cannot use a mouse, someone who uses a screen reader (software that reads the page aloud), someone with low vision, someone who is deaf, or someone who finds long or complicated writing hard.

It then tells you, in plain English, **the three things that matter most**, and gives you a full report you can pass to whoever looks after your website.

It does not change your website. It only reads pages that any visitor can see.

## Before you start
- You need to own or run the website, or have permission to test it.
- You need Windows 10 or 11 and an internet connection.
- You need Google Chrome or Microsoft Edge. Edge comes with Windows, so you almost certainly have it.

## Install it
1. Run the file called **Website-Accessibility-Check-Setup** that you were given.
2. If Windows shows a blue box saying "Windows protected your PC", select **More info**, then **Run anyway**. This appears for new apps that few people have downloaded yet. It does not mean anything is wrong.
3. The app opens when it has installed. You do not need administrator rights.

## Run a check
1. Type your website address, for example `www.example.org`.
2. Choose how thorough you want to be:
   - **Quick**: about 10 pages. A few minutes.
   - **Standard**: about 50 pages. Usually 10 to 20 minutes.
   - **Thorough**: about 150 pages. Can take 40 minutes to an hour. Best left running.
3. Tick the box to say you own the website or have permission to test it.
4. Select **Start the check**. You can leave the window open and do something else. You can stop at any time and keep what has been checked so far.

The check goes gently, a couple of pages at a time with a pause between each, so it does not slow your website down.

## Read your results
- **The things that matter most** come first, with what is wrong, who it affects and what to do.
- **Open the full report** shows everything, grouped by how serious it is. A problem marked as appearing on most pages is probably one shared cause (for example the header or the stylesheet), so fixing it once can clear it everywhere.
- **Save the report as a PDF** if you want to email it.
- If you have checked the same website before, you are told what has been fixed and what is new.
- Your results are kept in your Documents folder, in a folder called **Accessibility Checks**.

Each problem says how it was found. "A fixed test" is reliable. "A measurement that can be wrong" means please look at it yourself before acting.

## Where the problems are, and handing them to your developer
- **Where the problems are on the page:** for the pages that were looked at more closely, the report shows a picture with numbered boxes around some of the most serious problems, and a list saying what each number is. A second picture shows the order the Tab key would visit controls, drawn as numbered dots joined by a line (worked out from the page code, so it can differ a little from a real browser).
- **Ready to paste into a ticket:** in "Technical details for your developer", every problem has a block of text you can copy into an email or a bug tracker.
- **Spreadsheet:** choose "Open the list of problems as a spreadsheet" to get `issues.csv`, one row per problem.
- **Links that did not work:** the report lists addresses that gave an error while the site was explored, and the page that linked to each. Try them in your browser first, because some sites block automated visitors.
- **Your last checks:** counts of the kinds of problem found in your last few checks of the same site. These are counts, not a score, and checks of different sizes are not comparable.

## Hear your pages and see them the way others do
After a check you can choose **Hear a page read aloud**. The app reads one of your pages aloud with a voice on your computer, the way a screen reader might, and shows the words on screen as it goes. Listen for things that make no sense without the picture, such as "button, no name" or a row of links that all say "Read more". If your computer has no voice installed, the app tells you and still shows the written version.

The full report has a section called **How your site looks and sounds to different people**. It shows what a screen reader would announce for your pages, and pictures of the top of some pages zoomed in, on a small phone, in Windows High Contrast, in dark mode, in black and white, and as people with two kinds of colour blindness may see it. The colour blindness pictures are simulations, so they only approximate what people see.

The check also reads the words inside your pictures and compares them with the picture descriptions, measures text that sits on top of a picture, and looks for form boxes and buttons that are hard to see or tap. These are estimates, and each problem says how it was found.

This looks more closely at only some pages, the first few in a Quick check and more in a Thorough one, so it stays reasonably quick. All pages get the screen reader part.

## Listening to your recordings, and checking for flashing
If your website has recordings, such as a talk or a video with someone speaking, the check can **listen** to them. A speech recogniser built into the app, which works without the internet, writes down what it hears and compares that with your captions. It tells you if the captions look quite different from what is said, or if there are stretches of speech with no captions. It also saves a **draft transcript** for each recording it listened to, in a folder called "transcripts" next to your report. Every draft says at the top that a computer made it. It will contain mistakes, so treat it as a head start and not as a finished transcript.

The check also finds sound that **starts by itself**, audio with **no written version** beside it, and videos that may need **audio description**. And on a few pages it **watches for flashing**: content that flashes more than three times a second over a large part of the screen can trigger seizures in some people.

What to know before you rely on any of this:
- It only listens to recordings your own pages play. Videos embedded from YouTube, Vimeo and similar are never downloaded or listened to, so check those by watching them.
- It listens to the first three minutes of a recording, in English only. A page marked as another language is skipped.
- Speech recognition gets things wrong, especially with accents, background noise and music, so a difference it reports is an estimate. A computer cannot tell you captions are right, only that they look very different.
- The flashing check looks at the page about 15 times a second for a few seconds. It can miss the very fastest flashing, so a page it does not flag is not proven safe. Where it is unsure it asks you to look yourself. Please do not look if you are sensitive to flashing. Ask someone else.
- Only some pages are listened to and watched: a few in a Quick check, more in a Thorough one. Listening adds a few minutes.

## Optional: ask an AI model for a second opinion
The check works fully without this, and it is off unless you switch it on. An AI model can give an opinion on four things: whether a picture's description matches the picture, whether a message depends on colour alone, whether some wording is hard to follow (with a suggested rewrite), and whether keyboard focus can be seen. Every opinion is marked "Judged by an AI model" and is for a person to confirm. It never changes the "things that matter most" list. An AI can be wrong in both directions, so no AI findings does not mean no problems.

Choose **AI settings** on the first screen. You make one choice first:

**On this computer (recommended).** Safer for private pages: the pictures and text from your pages stay on this computer, and no key or payment is needed. It does not give better answers than an online service, and a computer without a powerful graphics card can be slow, so a Standard check may take much longer.
- This uses a free program called **Ollama**, which runs the AI model on your computer. Install it from the download page (the app has a button that opens it), run the installer, then choose "Check again" in the app. The app only talks to Ollama on your own computer.
- The model must be able to read pictures. The app lists the models already on your computer that can, and leaves out the rest. Ollama also offers "cloud" models that run on other companies' computers; the app leaves those out, because they would send your data away.
- To get a model, choose one of two to **download inside the app**. Each shows its size before you start (about 3 GB and about 6 GB), how much memory it needs, a progress bar and a **Cancel** button. If you cancel, what was already downloaded is kept and a later download carries on. Check you have the free space first. Smaller models are not offered, because in our trials the ones we tried could not follow the instructions this check needs. Even the offered ones can give weak opinions, so always check them.
- On a computer without a graphics card, in one test each request took around half a minute, which adds about 5 minutes to a Quick check, 15 to a Standard check and 40 or more to a Thorough check.
- **Test it** sends a small test picture and two simple examples to the model. It tells you whether the model could see the picture and judged the examples correctly. A model that fails is likely to give unreliable opinions. Passing is only a basic check.

**An online AI service.** Pictures and short pieces of text from your pages are sent over the internet to the company you choose. You need an account and a key, and it costs money on your account.
- Pick the service by name (Anthropic, OpenAI, Google, Mistral, OpenRouter, or another), paste your key, choose "Load the list of models" and pick a model. If the service has no list, type the model name instead.
- The address is filled in for you. The address, the prices and the spending limit are under **Advanced**.
- A key you save is tied to that service and that address. It is never used for another service or another address, and never for a model on your computer. If you change either, paste the key again. Your key is protected by Windows and is never written to your results, the report or any log. If your computer cannot protect it, the app will not save it and will hold it until you close the app.
- **Prices and the spending limit:** if you enter what your service charges, the check stops when the estimated cost reaches your limit. If you leave the prices empty, the check cannot count money, so the limit does nothing. It is then limited by the number of requests instead (10 for a Quick check, 30 for Standard, 80 for Thorough), and the report says the cost was not estimated.

Tick **Also ask an AI model** when you start a check. Before anything starts you are shown exactly what the AI would see (small cropped pictures with form boxes blanked, the descriptions of those pictures, and short pieces of visible text with email addresses and phone numbers replaced) and what it would not see (cookies, anything typed into a form, whole pages, pages with a password box, or your earlier results). For an online service you are also told where it is sent and what it may cost. You must agree.

**Not yet verified:** the app has been tested against stand-ins for these services and for Ollama, and against a real Ollama in one test environment, not against every real service. Use **Test it** first, and judge the opinions for yourself until the tool has been scored on real runs.

## Check problems one by one
Some things a computer cannot decide, such as whether pale text on a photograph is readable, whether a link can be told apart from the words around it without colour, or whether a picture's description really says what the picture shows. Choose **Check problems one by one** on the results screen. The app shows one small picture from your website and asks one question about it: Yes, No, or "I can't tell". Your answers are saved as you go, and **Add my answers to the report** puts them in the report under "Confirmed by a person".

- An answer covers only the picture you were shown. It does not say anything about the rest of your site, and "Yes, I can read it" is your judgement from a picture, not a measurement.
- Only some items are asked about (10 for a Quick check, 30 for Standard, 60 for Thorough). The report says how many more were found but not asked, and that they have not been reviewed.
- If you cannot judge a picture, for example because you use a screen reader, choose "I can't tell" and ask a sighted colleague to do it.

## Check it with a real person
A computer cannot tell whether a page makes sense when read aloud, whether captions are right, or whether a form is easy to complete. Select **Check it with a real person** for a list of steps tailored to your website. Windows has a built-in screen reader called Narrator, and NVDA is free, so you can try this yourself. Your answers are saved as you go, and you can add them to the report. The report only claims something was checked by a person when you have done it.

The most valuable step is the last one: ask people who use assistive technology every day to try your most important journey, and pay them for their time.

## What this cannot tell you
- It cannot tell you that your website is accessible or meets the law. Nothing automatic can.
- Unless you use the optional AI check, it cannot judge whether pictures are described well, and even then the AI's view is only an opinion. It cannot tell you whether captions are accurate, or whether your writing is easy to understand. It can spot descriptions that are plainly useless, such as a file name.
- What the app reads aloud and shows is an approximation. Real screen readers such as Narrator, NVDA, JAWS and VoiceOver word things differently, and the colour blindness pictures are simulations.
- Reading words inside pictures works for English text only, and can miss stylised or very small lettering.
- It does not look inside PDFs, behind logins, or at pages it could not reach.
- Parts of your pages supplied by other companies, such as an embedded map, are listed separately because you usually cannot fix them yourself.
- It only checks the pages it visited. A quick check covers a small sample.

## Your privacy
Everything happens on your computer unless you switch on the optional AI check (see above). Otherwise the app contacts only the website you type in, and anything those pages load themselves, exactly as a normal browser would. Recordings are downloaded from your own pages to be listened to, and the speech recogniser is built into the app and never fetches anything from the internet. Nothing is sent to us or to anyone else. Your results stay in your Documents folder until you delete them.

## If something goes wrong
- **"We could not find a web browser"**: install Google Chrome, then try again.
- **"No pages could be checked"**: check the address and your internet connection. Some websites block automated visitors.
- **The check is very slow**: use Quick first, or leave a Thorough check running while you do something else.
