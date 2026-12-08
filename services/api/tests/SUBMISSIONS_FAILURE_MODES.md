# Failure modes of school submissions

`POST /api/v1/submissions` is the API's only write, its body holds someone's name and email, and anyone can call it.
Every test of `test_submissions.py` maps to a mode below, and runs on a real PostGIS database through the real application.

| Mode | What could go wrong |
| --- | --- |
| SUB1 | A row breaks a rule the form keeps: a count out of range, 0 classrooms or teachers, more permanent classrooms than classrooms, an unknown choice, a text too long, blank, with nothing that shows, on two lines, turned round or no address, a study school without its ID, a new one without a place. |
| SUB2 | The form, the API and the table drift apart: a limit, a choice, the characters taken or the way they are counted differs, so a reader's details pass one and are lost at the next. |
| SUB3 | With sign-in on, someone without an allowed account can send. |
| SUB4 | A lost answer and a retry store a school twice, or a retry is refused; an id used again for something else overwrites or hides the first. |
| SUB5 | One address, or everyone together, can fill the table; or two requests at once both take the last place under a cap, or one id is stored twice. |
| SUB6 | Submissions are taken before the operator turns them on, or turning them off needs new code; with the table missing, the API answers as if it stored something. |
| SUB7 | A study school that the study does not have, or that is in the list, is taken; or the sender's words for its name and place are stored instead of the record's. |
| SUB8 | A huge, malformed or non-JSON body costs memory or a 500, an unknown field is let through, or a value is quietly turned into another type. |
| SUB9 | SQL or a spreadsheet formula in a text does something other than be stored as text. |
| SUB10 | The Supabase Data API roles can read or write the table. |
| SUB11 | A name, an email or an organisation reaches a log line, an error body or a validation message; or the table refuses a row the API let through, which the database then logs in full. |
| SUB12 | A route reads, lists, changes or deletes submissions, another site's page can send one, or an answer is cached. |
| SUB13 | A submission changes the study, before or after someone reviews it: its inputs, its results, any other table or what the API serves. |
| SUB14 | Applying the migration again changes the table or loses a row. |
| SUB15 | The web tests' mock answers something the real API does not. |
| SUB16 | A flood of submissions, even refused ones, takes the connections or threads the reads need, or piles up in memory. |
| SUB17 | A stuck lock, a slow statement or an instance frozen while it holds the lock stops everyone's submissions. |
| SUB18 | A client that hangs up is logged as a fault of the API. |

| Test | Modes |
| --- | --- |
| `test_the_table_refuses_what_the_form_refuses` | SUB1 |
| `test_the_form_the_api_and_the_table_share_their_limits_and_count_characters_alike` | SUB2 |
| `test_the_form_the_api_and_the_table_take_the_same_characters` | SUB1, SUB2, SUB11 |
| `test_the_form_the_api_and_the_table_share_their_choices` | SUB2 |
| `test_the_api_refuses_what_the_form_refuses_and_names_only_the_field` | SUB1, SUB8, SUB11 |
| `test_with_sign_in_on_only_an_allowed_account_can_send` | SUB3 |
| `test_a_stored_submission_holds_what_was_sent_and_nothing_about_the_computer` | SUB7, SUB13 |
| `test_a_submission_changes_no_other_table` | SUB13 |
| `test_no_status_of_a_submission_changes_what_any_reader_gets` | SUB13 |
| `test_the_same_submission_again_gets_the_same_answer_and_one_row` | SUB4 |
| `test_an_id_used_for_something_else_is_refused_and_the_first_row_stays` | SUB4 |
| `test_one_address_is_capped_by_the_hour_whatever_its_case` | SUB5 |
| `test_everyone_together_is_capped_by_the_day` | SUB5 |
| `test_over_the_cap_a_refusal_and_a_repeat_do_not_wait_for_the_lock` | SUB4, SUB16 |
| `test_a_stuck_lock_and_a_slow_statement_each_end_the_request` | SUB17 |
| `test_an_instance_that_freezes_with_the_lock_gives_it_up` | SUB17 |
| `test_a_flood_waits_in_a_short_queue_and_leaves_the_reads_alone` | SUB16 |
| `test_requests_at_once_cannot_pass_a_cap` | SUB5 |
| `test_one_id_sent_many_times_at_once_is_stored_once` | SUB4, SUB5 |
| `test_submissions_are_off_until_the_operator_turns_them_on` | SUB6 |
| `test_without_the_table_nothing_is_said_to_be_stored` | SUB6, SUB11 |
| `test_a_school_the_study_cannot_take_is_refused` | SUB7 |
| `test_a_record_the_table_would_refuse_is_tidied_not_refused` | SUB7, SUB11 |
| `test_a_client_that_hangs_up_is_not_logged_as_a_fault` | SUB18 |
| `test_a_body_that_is_too_large_or_not_json_is_refused_before_it_is_parsed` | SUB8 |
| `test_sql_and_formulas_are_stored_as_the_text_they_are` | SUB9 |
| `test_the_data_api_roles_hold_nothing_on_the_table` | SUB10 |
| `test_no_personal_detail_reaches_a_log_or_an_error` | SUB11 |
| `test_no_other_method_and_no_other_site_reaches_submissions` | SUB12 |
| `test_applying_the_migration_again_changes_nothing` | SUB14 |
| `test_the_mocks_answers_are_the_apis_own` | SUB2, SUB15 |
