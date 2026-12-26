-- A pending purchase must never point at another investor's application.
-- Preserve optional standalone pending purchases, where application_id is null.
-- The referenced application's owner and sale round must both match.
ALTER POLICY purchases_insert_own_pending ON public.purchases
TO authenticated
WITH CHECK (
 user_id = (SELECT auth.uid())
 AND status = 'pending'
 AND confirmed_at IS NULL
 AND token_amount IS NULL
 AND (
  application_id IS NULL
  OR EXISTS (
   SELECT 1 FROM public.investor_applications AS application
   WHERE application.id = purchases.application_id
    AND application.user_id = (SELECT auth.uid())
    AND application.round_key = purchases.round_key
  )
 )
);
