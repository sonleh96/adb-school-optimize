"use client";

import { useFormStatus } from "react-dom";

/**
 * A form's submit button that turns off and says so while the form is being sent. Sending an email takes a few
 * seconds, and a person who clicks again in that time asks Supabase twice; it refuses the second, within a minute
 * of the first, and that refusal used to be what the page reported.
 */
export function SubmitButton({
  label,
  pendingLabel,
  disabled = false,
}: {
  label: string;
  pendingLabel: string;
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={disabled || pending}>
      {pending ? pendingLabel : label}
    </button>
  );
}
