# What the tool does {#sec-overview}

The tool helps education planners in Papua New Guinea decide which existing secondary schools to inspect first.
It works only from records that have already been gathered, and it shows the reasons behind every place in the list.
It is called RISE-PNG, and it is at <https://adb-school-optimize.vercel.app>.
Anyone can read its public pages, and people who sign in with a work email that has access can open the list itself.

This is a research tool.
The research team is still reviewing the paper behind it, and neither the list nor this guide is a decision or a policy of the Asian Development Bank (ADB).
The app's "About RISE-PNG" page says whom to contact.

## The decision it supports {#sec-decision}

Inspection visits have to start somewhere, and the school records are uneven.
The tool answers two questions.
Which schools do the records suggest visiting first?
Which records need checking before their schools can be compared at all?

The study gathered 212 school records, and the tool splits them into two groups.

- **An ordered list of 124 schools.**
  Their records hold everything the method needs, so each school has a score and a rank.
- **88 records to verify.**
  A detail is blank, or the record gives 0 classrooms.
  These schools have no rank, and the tool shows what to check for each one.

The second group is a result in its own right.
A school without a rank is a school we cannot compare yet, and its need may be high or low.

## What it does not do {#sec-not}

A rank is a place on an inspection list.
It does not measure a school's true need, its building condition or its safety.
The tool does not estimate what repairs would cost or achieve, choose sites for new schools, or allocate money.
No one has yet compared the list with what inspectors find on site.
The chapter on [limits and responsible use](#sec-limits) says what to check before acting on it.

## The paper's words and the app's words {#sec-words}

The research paper and the app describe the same method in different words, because the app is written for readers who open it once.
This guide uses the paper's terms and symbols where precision matters, and [](#tbl:words) gives the app's label for each.
The 88 schools without a rank are "records to verify" throughout.

| In the paper | In the app | Meaning |
|:-----------------|:---------------------|:------------------------------|
| Eligible school | Can be put in order | The record passes the evidence gate |
| Verification queue | Not in the list yet | The record fails the gate |
| Area context, $A$ | District context | Six figures for the school's district |
| Locality disadvantage, $\ell$ | Remoteness | The recorded remoteness category |
| Reach, $R$ | Walking reach | People within walking distance |
| Weight | Share | How much a part counts |
| Primary score, $S_0$ | Combined factors, without urgency | The main method |
| Need-first | Need-first rule | School need alone sets the order |
| Bottleneck, $T_0$ | Largest-factor rule | Favours the larger of $N$ and $A$ |
| Rank bounds | Possible ranks; a range | For a school with a figure missing |
| Persistent | Often in the top 20 when shares change | At least 80% of runs, in every setting |
| Supplied urgency, $U$ | Urgency rating (source unknown) | Left out of the main method |

Table: The paper's terms and the labels the app shows. {#tbl:words}
