# Standard Operating Workflows

## 1. Preview & Post Order Earning / Refund Reversal
1. Open a member in **Members & Ledger** or click **Earn / Reverse** in the workspace header.
2. Provide `sourceSystem`, `sourceId`, `version`, and `orderAmountCents`.
3. Run **Preview** to inspect the matched frozen rule version, tier multiplier, rounding, and cap before posting.
4. For refunds or cancellations, switch to **Reverse**, select the original earn entry, provide the reason, and post the linked counter-entry.

## 2. Atomic Coupon Redemption & Revocation
1. In **Coupons & Redemptions**, choose a coupon (e.g., `C-50OFF-2606`) and click **Redeem**.
2. Select the member and quantity to preview point cost, remaining stock, per-member limit, and expiry date before confirming atomic deduction.
3. To revoke a coupon, click **Revoke**, enter the mandatory reason and approver, and confirm.

## 3. Manual Adjustments & Anti-Fraud Review
1. Operators submit manual compensations in **Risk & Approvals** with reason, source reference, and designated approver; balance remains unchanged until approved.
2. Approvers approve or reject pending requests; approval appends a ledger entry and updates the balance atomically.
3. Flag suspicious accounts to freeze them without deleting records; approvers can later confirm fraud or clear and unfreeze.
