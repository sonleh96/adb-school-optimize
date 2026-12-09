# Using the web app {#sec-app}

This chapter takes the app one task at a time, in the order a new reader meets them.
Labels in quotation marks are the words on screen.
The pictures show the app running on invented schools with a blank background map, so their counts differ from the real list.
Some of the invented schools have a range of ranks, which no school on the real list has today.

## Open the site and sign in

Go to <https://adb-school-optimize.vercel.app>.
Every page, the homepage included, needs a sign-in with a work email that has access.

1. Choose "Open the list". The sign-in page opens.
2. Type your address under "Work email" and choose "Email me a code".
3. Type the code from the email within 15 minutes and choose "Sign in".

There is no password.
If the page says that your email does not have access yet, ask the project team to add you.
"Get a new code or use another email" starts again, and "Sign out" is at the top right of the list.

On a first visit a "Start here" panel offers short guides that point at parts of the screen.
Choose "Explore on my own" to close it and "Show guides" to bring it back.

## Read the list

The list is on the left and the map is on the right.
Each row gives a school's rank, its name, its province and, after "Why", the main reason it sits there.
The first school is the one the records suggest looking at first.

![The top of the list, and part of the map with its key. Each row gives one reason in plain words, and the numbered circles are the first ten schools.](figures/app-list.png){#fig:app-list width=100% alt="Left, the line '25 schools: 22 in order, then 3 to verify', a Province button, and the first four schools with rank, name, province and a sentence after Why. Right, part of the map and its key: a numbered circle for ranks 1 to 10, a dot for one rank, a ring with a centre dot for a range of ranks, and an empty ring for a school not in the list yet."}

If an air-quality, emissions or land-cover figure is missing, a school shows the range of ranks it could take, such as "12th to 19th".
No school on the main list has a range with the 2025 data.
The line above the list counts the schools in order and the records to verify.

To find a school, choose "Province".
You can pick a province, then a district, or type part of a name under "School name".
The ranks do not restart, so the first school shown for a province may be 3rd or 40th in the whole list.
"Clear" brings every school back.

## See why a school sits where it does

Select a school in the list or on the map, and its card opens.
On a narrower screen the card replaces the list, and "The list" at the top of the card takes you back.

![A school's card, cut in two to fit. The numbered reasons are the ones that add most to the score, and the line under each compares the school with the others in the list.](figures/app-card.png){#fig:app-card width=100% alt="Left, the top of the card: Sample School 08, 1st, buttons to print the school and to report a wrong record, and Why it sits here. Right, its school need of 0.793 with three numbered reasons, classrooms not of permanent materials, remoteness and teacher housing shortfall, each with a bar and a small chart."}

Read the card from the top.

- **The rank**, with the number of schools it counts among.
- **"Why it sits here"** sets out the five parts of school need and numbers the reasons that add most to the score. The small charts place the school among the others in the list.
- **"Often in the top 20 when the shares of its inputs change"** appears on some cards. Those schools stayed in the top 20 in at least 8 of every 10 runs when the research team changed the weights at random.
- **"In numbers"** gives the score and what each part adds to it. The [method chapter](#sec-method) explains the parts.

The arrows at the top of the card move to the previous or next school.
"See it among all schools" opens the charts page with the school marked.

## Check the records to verify

Scroll past the last ranked school to "Not in the list yet".
These schools have no rank because a detail is blank or a recorded value needs checking.
Their order is by province, district and name, and it is not an order of priority.

![Records to verify, grouped by what to verify, and the card of one of them. The card names the blank detail.](figures/app-verify.png){#fig:app-verify width=100% alt="Left, three invented schools under the headings 3 kinds of detail missing, Remoteness off the scale and Teacher count blank, each with a list of what to verify. Right, the card of Sample School 21, which says Cannot be put in order yet and that the number of teachers is blank."}

Each row lists what to check under "What to verify".
Use "Group by" and choose "What to verify" to bring schools with the same gap together, which helps when one office can fill it for several schools.

## Add or complete a school {#sec-app-yours}

You can see the rank a school would have if its missing details were known.
Choose "Add or complete a school", the dark blue button under the map's key, or beside "List" and "Map" on a phone.
A panel opens where a school's card does, and the list and the map stay as they are.
For a tour of the panel, choose "Show guides", then "How to add or complete a school".

There are three ways to start.

- On the card of a record to verify, choose "Fill in the missing details".
- In the panel, choose one of the schools that are not in the list yet: press its empty ring on the map, its row in the list, or pick it by name and choose "Fill in its details".
- For a school that is not in the study, choose "Add a school from outside the study" and give its name, province and district.

Every school needs the same 13 details: the counts of classrooms, permanent classrooms, teachers, teacher houses and six facility types, then the power source, the water source and the remoteness category.
For a school of the study the form opens with what the record holds, and leaves empty and marks what is missing or needs checking.
The study's scales have no step for a school with no power or no water source, so such a school cannot have a rank here.

"See the rank" gives two ranks, worked out against the schools in the list and any others you have entered.

- **"Rank under the main method"** is one rank for a study school whose other parts are all known. It is the rank the scoring engine would give if the study's record held the same details. A school from outside the study shows a range, because the study has no walking reach, air quality, emissions or land cover for it. Its district context is the study's figure for the district, or is unknown too if the district is not listed. Each unknown part counts as anything from nothing to its full weight, and nothing is filled in.
- **"Rank by school need alone"** uses only the 13 details. Schools with the same school need share a rank.

These are your own figures, not study results, and no one has checked them.
They stay in your browser unless you send them, and they change nothing in the list, the map, the charts or the files.
A school you add is not drawn on the map, because it has no location.
If you leave a form before it is finished, the panel keeps what you typed until you close the tab and offers to continue.
"Download as a spreadsheet" saves your schools as a CSV file.

"Send to the research team" sends one school for the team to check.
It asks for your name, email address and organisation, so that the team can check the details with you.
Nothing leaves your browser until you choose "Send", and you do not need to send anything to see a rank.
The result then says the day it was sent.
The list does not change until someone has checked the details and loaded new data.
If you change the school later, the result says that the changes have not been sent.
If sending does not work, the panel keeps what you typed and offers "Try again" and "Send by email instead".
Removing a school from your browser does not delete what you already sent; the privacy page says whom to ask.

## Change how the list is ordered

The app opens on the main method, and most readers should stay there.
Choose "Change how the list is ordered" to see the alternatives.

- "Combined factors, without urgency" is the main method.
- "Combined factors, with urgency" is the earlier method, which adds a rating whose source has not been traced.
- "Other ways to order the list (5)" holds the remaining five rules, each with a one-line description.

![The choice of method, and the summary that compares the main method with the earlier one.](figures/app-order.png){#fig:app-order width=100% alt="Left, the method panel with two buttons, Combined factors without urgency, which is chosen, and Combined factors with urgency, and a link to five other ways to order the list. Right, the What changed panel, which says in words how far schools move between the two methods."}

The link "Compare with the earlier method, which also counts an urgency rating" keeps the main list and adds a "What changed" summary.
If you choose a different rule, "Back to the paper's main rule" returns you to the main method.
No rule has been shown to find true need better than another.

## Read the map

Darker dots come earlier in the list.
A ring with a dot in the centre is a school with a range of ranks, and an empty ring is a record to verify.
"What the map shows" opens the full key, which also says how many schools have no location and so are missing from the map.
Point at a mark to see the school's name, and select it to open the card.
Choosing a province moves the map to it.

## Look at the charts

"Charts of all schools" is linked above the list.
The page answers four questions: how schools compare on each part of school need, how stable the list is, what puts a school in the top 20, and where the schools are, with how many of each province's schools are in the top 20.
Pick a school under "Mark a school" to highlight it in every chart that holds it.
"Show the numbers" under a chart gives the same information as a table.

![Part of the charts page with one school marked. Each dot is a school in the list, and the dark dot is the marked one.](figures/app-charts.png){#fig:app-charts width=100% alt="Two dot charts side by side, for the share of permanent classrooms and for teacher houses per teacher. A larger dark dot marks Sample School 03 in each, and a sentence below gives its figures."}

## See the method details

Turn on "For researchers: show method details" at the top of the screen.
The list then shows scores, and extra controls appear, among them these.

- "Formula" shows the rule's formula and the weight of each part.
- "Compare rules" sets any two rules side by side and draws how each school moves between them.
- "Show the sensitivity check" moves the schools with a range to where they would sit if their missing figures added as much as they can.

A school's card gains the value and weight of every part, its rank under all seven rules and the recorded counts.
For a school in the random-weight test, it also shows how often the school stayed in the top 20.

"Help" has plainer explanations for everyone: common questions, "Explain this screen", "Glossary of terms" and "How this works".

## Print, download and share

Choose "Download or print the list".
The panel follows the province, district and name you have chosen, and [](#tbl:app-downloads) says what each choice gives.
"Copy link" copies an address that opens the same screen, filters included; the person who receives it must sign in.

| Choose | You get | What is in it |
|:-----------------------|:---------------|:-----------------------------------------------|
| "Download the list" | CSV file | Every ranked school on screen: rank, school, province, district and main reason. The first lines give the method, the date, the data version and the caveat. |
| "Print the list" | Printout or PDF | The same rows and opening lines. To print the records to verify as well, close the panel and use your browser's own print command. |
| "Download the research file" | CSV file | The first 20 schools, or 10 or 30 if chosen in the method details, plus schools whose range reaches that far. It has coordinates, the value of each part, what each adds, scores and ranks, under a full method record. It follows the province and district but not the name search. |
| "Download the saved views" | JSON file | The name and link of each saved view, with the method record of the rules they use. |
| "Print this school", on its card | One page | The school's rank, main reasons, what its record leaves open, and a link back to its card. |

Table: What each download and printout contains. The files name real schools, and the research file gives their locations, so share them with the same care as the list. {#tbl:app-downloads}

For a meeting, choose "Show guides" and find "Saved views for meetings".
"Save this view" keeps the current screen under a name you type, and "Presentation mode" steps through your views.
Saved views stay in your own browser, so use "Copy all links" in the download panel to pass them on.

## Report a wrong record

Open the school's card and choose "Is this record wrong?".
Tick what looks wrong, such as a count or the place on the map, and choose "Open my email".
Your email program opens a message to the research team with the school, the data version and your choices filled in.
Add what you know and send it.
The app itself sends and stores nothing, and the list does not change until the team loads corrected data.

## Read the explanation pages

The footer of the homepage and the other explanation pages links to each of them; they hold no single school's data.
"About RISE-PNG" says what the ADB project behind the tool is and links to ADB's own pages for it.
When an old printout disagrees with the screen, compare the method, the date and the data version in its first lines with those of a new download.
