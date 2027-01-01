import platform from "#src/platform/index";
import Services from "#src/services/index";
import { Ctx } from "#src/services/utils";
import config from "config";
import { Router } from "express";
import { checkClientRoles, checkRole } from "../../common";
import Invoices, {
  InvoiceLine,
  InvoicesDefinition,
  Recipient,
} from "../invoices/entities/invoices";

import Clients, {
  ClientsDefinition,
} from "#src/services/clients/entities/clients";
import _ from "lodash";
import { generatePdf } from "../invoices/services/generate-pdf";
import {
  markEmailReceived,
  markEmailSent,
  scheduleEmailSendResultCheck,
} from "../invoices/services/email-send-result";
import InternalAdapter from "./adapters/internal/internal";
import {
  SigningSessions,
  SigningSessionsDefinition,
} from "./entities/signing-session";
import { updateSigningSession } from "./services/create";
import {
  findLatestSigningSession,
  isValidAccessToken,
} from "./services/latest";
import { uploadDocumentToSigningSession } from "./services/upload";
import {
  cancelSigningSessions,
  expireOtherSigningSessions,
  generateEmailMessageToRecipient,
} from "./services/utils";

/**
 * Check if internal signing adapter is enabled
 */
function isInternalSigningEnabled(): boolean {
  const adapterType = config.has("signature.adapter")
    ? config.get<string>("signature.adapter")
    : "documenso";
  return adapterType === "internal";
}

/**
 * Save optional lines selected by user to the invoice
 */
async function saveInvoiceOptions(
  ctx: any,
  invoice: Invoices,
  options: any[],
  altReference?: string
) {
  if ((!options || options.length === 0) && !altReference) {
    return;
  }

  const db = await platform.Db.getService();

  if (options && options.length > 0) {
    const lines = options.map((line: any, index: number) => ({
      index,
      value: [line.article, line.quantity, line.unit_price],
    }));

    invoice.content = invoice.content.map<InvoiceLine>((line) => {
      const foundLine = lines.find((l) =>
        _.isEqual(l.value, [line.article, line.quantity, line.unit_price])
      );

      if (foundLine) {
        const realLine = options[foundLine.index];
        return {
          ...line,
          optional: realLine.optional,
          optional_checked: realLine.optional_checked,
        };
      }

      return line;
    });
  }

  if (altReference) {
    invoice.alt_reference = altReference;
  }

  await db.update<Invoices>(
    ctx,
    InvoicesDefinition.name,
    { id: invoice.id },
    invoice
  );
}

/**
 * Get PDF for invoice, preferring signed document if available
 */
export async function getPdfForInvoice(
  ctx: any,
  invoice: Invoices,
  invoiceId?: string
): Promise<{ name: string; pdf: Buffer }> {
  const { name, pdf: generatedPdf } = await generatePdf(
    { ...ctx, client_id: invoice.client_id },
    invoice
  );

  // Try to get the signed document with certificate if available
  try {
    const signedDocument =
      await Services.SignatureSessions.downloadSignedDocument(
        ctx,
        invoiceId || invoice.id
      );
    return { name, pdf: signedDocument };
  } catch (err) {
    // No signed document available, use the generated PDF
    return { name, pdf: generatedPdf };
  }
}

/**
 * Send confirmation emails to recipients after signing
 */
async function sendSigningConfirmationEmails(
  ctx: any,
  invoice: Invoices,
  signingSession: SigningSessions
) {
  const db = await platform.Db.getService();
  const recipients = invoice.recipients || [];

  for (const recipient of recipients) {
    const { message, subject, htmlLogo } =
      await generateEmailMessageToRecipient(ctx, "signed", invoice, recipient, {
        signingSession,
      });

    const { name, pdf } = await getPdfForInvoice(ctx, invoice, invoice.id);

    const client = await db.selectOne<Clients>(ctx, ClientsDefinition.name, {
      id: invoice.client_id,
    });

    await platform.PushEMail.push(
      ctx,
      recipient.email,
      message,
      {
        from: client?.company?.name || client?.company?.legal_name,
        subject: subject,
        attachments: [{ filename: name, content: pdf }],
        logo: htmlLogo,
      },
      client.smtp
    );
  }
}

/**
 * Create timeline event for document signing
 */
async function createSigningTimelineEvent(
  ctx: any,
  invoice: Invoices,
  signingSession: SigningSessions
) {
  await Services.Comments.createEvent(ctx, {
    client_id: invoice.client_id,
    item_entity: "invoices",
    item_id: invoice.id,
    type: "event",
    content: `Signé par ${signingSession.recipient_email}`,
    metadata: {
      event_type: "quote_signed",
      email: signingSession.recipient_email,
      session_id: signingSession.id,
    },
    documents: [],
    reactions: [],
  });
}

export default (router: Router) => {
  router.post(
    "/:clientId/send-invoice/:id",
    checkRole("USER"),
    checkClientRoles(["INVOICES_WRITE"]),
    async (req, res) => {
      const ctx = Ctx.get(req)!.context;
      if (!req.body.recipients) throw new Error("Recipients are required");

      const { signingSessions, sentEmails, deliveries } =
        await Services.SignatureSessions.createSigningSessions(
          ctx,
          req.params.id,
          req.body.recipients,
          false,
          { revokePreviousLinks: req.body.revoke_previous_links === true }
        );

      const db = await platform.Db.getService();
      const invoice = await db.selectOne<Invoices>(
        ctx,
        InvoicesDefinition.name,
        {
          id: req.params.id,
          client_id: ctx.client_id,
        }
      );

      if (!invoice) {
        throw new Error("Invoice not found");
      }

      // Recipients that actually received the document (keep their signer/viewer
      // role so the timeline keeps rendering them like before).
      const sentRecipients = (req.body.recipients as Recipient[]).filter((rec) =>
        sentEmails.includes(rec.email)
      );

      // Insérer l'événement "envoyé" dans la timeline pour les destinataires
      // qui ont bien reçu le document.
      if (sentRecipients.length > 0) {
        await Services.Comments.createEvent(ctx, {
          client_id: invoice.client_id,
          item_entity: "invoices",
          item_id: invoice.id,
          type: "event",
          content: `Envoyé à ${sentRecipients
            .map((rec) => rec.email)
            .join(", ")}`,
          metadata: {
            event_type:
              invoice?.type === "quotes" ? "quote_sent" : "invoice_sent",
            recipients: sentRecipients,
          },
          documents: [],
          reactions: [],
        });
      }

      // Indicateur "envoyé" (bleu) tout de suite, de façon optimiste.
      if (sentRecipients.length > 0) {
        await markEmailSent(ctx, invoice);
      }

      // Les emails sont partis sans bloquer la requête ; le transport remonte
      // son résultat de façon asynchrone dans `deliveries`. On vérifie l'état
      // d'envoi après un délai et on enregistre alors le problème éventuel
      // (timeline + notification + tag sur le document), en différenciant
      // l'échec total de l'envoi partiel.
      scheduleEmailSendResultCheck(
        ctx,
        invoice,
        req.body.recipients as Recipient[],
        deliveries
      );

      res.json(signingSessions);
    }
  );

  // Always answers with a 1x1 transparent GIF, even on error, so mail clients
  // never show a broken image.
  const sendTrackingPixel = (res: any) => {
    const pixel = Buffer.from(
      "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
      "base64"
    );
    res.set("Content-Type", "image/gif");
    res.set("Content-Length", String(pixel.length));
    res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.set("Pragma", "no-cache");
    res.send(pixel);
  };

  // Public open-tracking pixel embedded in the sent email, attributed to a
  // specific recipient via their signing-session id. When a mail client fetches
  // it, that recipient is flagged as delivery-confirmed (green dot in the
  // timeline). A hit proves the message reached the recipient's mailbox — not
  // that a human opened it (Apple MPP pre-fetches).
  router.get("/track/:invoiceId/:sessionId/pixel.gif", async (req, res) => {
    try {
      const ctx = Ctx.get(req)!.context;
      const db = await platform.Db.getService();
      const session = await db.selectOne<SigningSessions>(
        { ...ctx, role: "SYSTEM" },
        SigningSessionsDefinition.name,
        { id: req.params.sessionId, invoice_id: req.params.invoiceId }
      );
      await markEmailReceived(
        ctx,
        req.params.invoiceId,
        session?.recipient_email
      );
    } catch (e: any) {
      platform.LoggerDb.get("signing-sessions").error(
        null,
        "Tracking pixel failed",
        e
      );
    }

    sendTrackingPixel(res);
  });

  // Backward-compatible document-level pixel (emails sent before per-recipient
  // tracking carry this URL). Flags the document "received" without attributing
  // it to a specific recipient.
  router.get("/track/:invoiceId/pixel.gif", async (req, res) => {
    try {
      const ctx = Ctx.get(req)!.context;
      await markEmailReceived(ctx, req.params.invoiceId);
    } catch (e: any) {
      platform.LoggerDb.get("signing-sessions").error(
        null,
        "Tracking pixel failed",
        e
      );
    }

    sendTrackingPixel(res);
  });

  router.get("/:id", async (req, res) => {
    const db = await platform.Db.getService();
    const ctx = Ctx.get(req)!.context;

    const signingSession = await db.selectOne<SigningSessions>(
      ctx,
      SigningSessionsDefinition.name,
      { id: req.params.id },
      {}
    );

    // Check if using internal signing mode
    const adapterType = config.has("signature.adapter")
      ? config.get<string>("signature.adapter")
      : "documenso";

    const mappedDocument = {
      ...signingSession,
      linventaire_signature: adapterType === "internal",
    };

    res.json(cleanSigningSession(mappedDocument));
  });

  /**
   * Generates a signing session for the given invoice, returns the signing URL
   */
  router.post("/:id/sign", async (req, res) => {
    const ctx = Ctx.get(req)!.context;
    const db = await platform.Db.getService();

    let signingSession = await db.selectOne<SigningSessions>(
      ctx,
      SigningSessionsDefinition.name,
      { id: req.params.id },
      {}
    );

    if (!signingSession) {
      return res.status(404).json({ error: "Signing session not found" });
    }

    if (signingSession.expired === true) {
      return res.status(400).json({ error: "Signing session is expired" });
    }

    if (signingSession.recipient_role !== "signer") {
      return res.status(400).json({ error: "Recipient is not a signer" });
    }

    if (signingSession.state === "sent" || signingSession.state === "signed") {
      return res.json(cleanSigningSession(signingSession));
    }

    const invoice = signingSession.invoice_snapshot as unknown as Invoices;

    if (!invoice) {
      throw new Error("Invoice not found");
    }

    if (invoice.type === "invoices") {
      return res.status(400).json({ error: "Cannot sign invoice" });
    }

    const options = req.body.options;
    const altReference = req.body.reference;

    // Prepare document to sign, but the signing session is not started yet
    const documentToSign =
      await Services.SignatureSessions.documentSigner.addDocumentToSign({
        signingSessionId: signingSession.id,
        title: invoice.reference,
        reference: signingSession.id,
        recipients: [
          {
            name: "Signer",
            email: signingSession.recipient_email,
          },
        ],
        subject: "",
        message: "",
        redirectUrl: config
          .get<string>("signature.webhook.signed")
          .replace(":signing-session", signingSession.id),
      });

    // Upload the PDF spapshot of the invoice to the document signer
    signingSession = await updateSigningSession(ctx, {
      ...signingSession,
      external_id: documentToSign.id,
      upload_url: documentToSign.uploadUrl,
      recipient_token: documentToSign.recipients[0].token,
    });
    await uploadDocumentToSigningSession(ctx, signingSession, options);

    // Add the signature field to the document
    const { positions } = await generatePdf(
      { ...ctx, client_id: invoice.client_id },
      signingSession.invoice_snapshot as unknown as Invoices
    );
    const document =
      await Services.SignatureSessions.documentSigner.getSigningSession(
        documentToSign.id
      );

    await Services.SignatureSessions.documentSigner.addField({
      document,
      position: positions.find((p) => p.label === "SIGNATURE"),
    });

    // Start the signing session
    await Services.SignatureSessions.documentSigner.sendToSign({
      documentID: documentToSign.id,
      sendEmail: false,
    });

    // Update the signing session with the signing URL
    signingSession = await updateSigningSession(ctx, {
      ...signingSession,
      signing_url: documentToSign.signingUrl,
      state: "sent",
    });

    // Save optional lines selected by the signer
    await saveInvoiceOptions(ctx, invoice, options, altReference);

    res.json(cleanSigningSession(signingSession));
  });

  router.post("/:id/view", async (req, res) => {
    const ctx = Ctx.get(req)!.context;
    const db = await platform.Db.getService();

    const signingSession = await db.selectOne<SigningSessions>(
      ctx,
      SigningSessionsDefinition.name,
      { id: req.params.id },
      {}
    );

    if (!signingSession) {
      return res.status(404).json({ error: "Signing session not found" });
    }

    if (signingSession.expired === true) {
      return res.status(400).json({ error: "Signing session is expired" });
    }

    // No need to view if already viewed or signed
    if (
      signingSession.state === "viewed" ||
      signingSession.state === "signed" ||
      signingSession.state === "cancelled"
    ) {
      return res.json(cleanSigningSession(signingSession));
    }

    updateSigningSession(ctx, {
      ...signingSession,
      state: "viewed",
    });

    res.json(cleanSigningSession(signingSession));
  });

  /**
   * Leads an expired signing session to the up-to-date one of the same
   * document (see findLatestSigningSession).
   * POST /:id/latest
   * Body: { token?: string }
   */
  router.post("/:id/latest", async (req, res) => {
    const ctx = Ctx.get(req)!.context;
    const db = await platform.Db.getService();

    const signingSession = await db.selectOne<SigningSessions>(
      ctx,
      SigningSessionsDefinition.name,
      { id: req.params.id },
      {}
    );

    if (!signingSession) {
      return res.status(404).json({ error: "Signing session not found" });
    }

    if (!signingSession.expired || signingSession.links_revoked) {
      return res.json({ id: null });
    }

    const documentSessions = await db.select<SigningSessions>(
      ctx,
      SigningSessionsDefinition.name,
      {
        client_id: signingSession.client_id,
        invoice_id: signingSession.invoice_id,
      },
      {}
    );

    res.json(
      findLatestSigningSession(
        signingSession,
        documentSessions || [],
        req.body?.token
      )
    );
  });

  router.post("/:id/confirm-signed", async (req, res) => {
    if (isInternalSigningEnabled()) {
      return res.status(400).json({ error: "Internal signing enabled" });
    }

    const ctx = Ctx.get(req)!.context;
    const db = await platform.Db.getService();

    const signingSession = await db.selectOne<SigningSessions>(
      ctx,
      SigningSessionsDefinition.name,
      { id: req.params.id },
      {}
    );

    if (!signingSession) {
      return res.status(404).json({ error: "Signing session not found" });
    }

    if (signingSession.expired === true) {
      return res.status(400).json({ error: "Signing session is expired" });
    }

    // No need to sign if already completed or cancelled
    if (
      signingSession.state === "signed" ||
      signingSession.state === "cancelled"
    ) {
      return res.json(cleanSigningSession(signingSession));
    }

    // TODO we should check if any recipients have signed !!!
    // TODO here we don't check anything and just mark as signed anyway !!

    await updateSigningSession(ctx, {
      ...signingSession,
      state: "signed",
    });

    const invoice = signingSession.invoice_snapshot as unknown as Invoices;

    // Send confirmation emails
    await sendSigningConfirmationEmails(ctx, invoice, signingSession);

    await expireOtherSigningSessions(ctx, [signingSession]);

    // Create timeline event
    await createSigningTimelineEvent(ctx, invoice, signingSession);

    res.json(cleanSigningSession(signingSession));
  });

  router.post("/:id/cancel", async (req, res) => {
    const ctx = Ctx.get(req)!.context;
    const db = await platform.Db.getService();

    const signingSession = await db.selectOne<SigningSessions>(
      ctx,
      SigningSessionsDefinition.name,
      { id: req.params.id },
      {}
    );

    if (!signingSession) {
      return res.status(404).json({ error: "Signing session not found" });
    }

    if (signingSession.expired === true) {
      return res.status(400).json({ error: "Signing session is expired" });
    }

    // No need to cancel if already signed or cancelled
    if (
      signingSession.state === "signed" ||
      signingSession.state === "cancelled"
    ) {
      return res.json(cleanSigningSession(signingSession));
    }

    const invoice = signingSession.invoice_snapshot as unknown as Invoices;

    if (!(invoice?.type === "quotes" || invoice?.type === "credit_notes")) {
      return res.json(cleanSigningSession(signingSession));
    }

    await cancelSigningSessions(ctx, invoice);

    const recipients = (signingSession.invoice_snapshot as unknown as Invoices)
      .recipients;

    for (const recipient of recipients) {
      // Send email to recipient
      const { message, subject, htmlLogo } =
        await generateEmailMessageToRecipient(
          ctx,
          "cancelled",
          invoice,
          recipient,
          { signingSession }
        );

      const { name, pdf } = await generatePdf(
        { ...ctx, client_id: invoice?.client_id },
        invoice
      );

      const client = await db.selectOne<Clients>(ctx, ClientsDefinition.name, {
        id: invoice.client_id,
      });

      await platform.PushEMail.push(
        ctx,
        recipient.email,
        message,
        {
          from: client?.company?.name || client?.company?.legal_name,
          subject: subject,
          attachments: [{ filename: name, content: pdf }],
          logo: htmlLogo,
        },
        client.smtp
      );
    }

    // Insérer l'événement dans la timeline
    await Services.Comments.createEvent(ctx, {
      client_id: invoice.client_id,
      item_entity: "invoices",
      item_id: invoice.id,
      type: "event",
      content: `Signature du document annulée par ${signingSession.recipient_email}`,
      metadata: {
        email: signingSession.recipient_email,
        event_type: "quote_refused",
        reason: signingSession.reason,
      },
      documents: [],
      reactions: [],
    });

    res.json(cleanSigningSession(signingSession));
  });

  router.get("/:id/download", async (req, res) => {
    const ctx = Ctx.get(req)!.context;
    const db = await platform.Db.getService();
    const signingSession = await db.selectOne<SigningSessions>(
      ctx,
      SigningSessionsDefinition.name,
      { id: req.params.id },
      {}
    );

    if (!signingSession) {
      return res.status(404).json({ error: "Signing session not found" });
    }

    if (signingSession.expired === true) {
      return res.status(400).json({ error: "Signing session is expired" });
    }

    if (signingSession.state !== "signed") {
      return res.status(400).json({ error: "Document not signed yet" });
    }

    if (!signingSession.external_id) {
      throw new Error("External ID not found");
    }

    try {
      const signedDocumentBuffer =
        await Services.SignatureSessions.documentSigner.downloadSignedDocument(
          signingSession.external_id
        );

      if (signedDocumentBuffer) {
        res.type("pdf");
        res.send(signedDocumentBuffer);
      } else {
        res.status(404).send("Document not ready or not found");
      }
    } catch (e: any) {
      res.status(404).send("Can't download signed document: " + e.message);
    }
  });

  /**
   * Request verification code for internal signing
   * POST /:id/request-verification
   * Body: { email: string }
   */
  router.post("/:id/request-verification", async (req, res) => {
    const ctx = Ctx.get(req)!.context;
    const db = await platform.Db.getService();

    if (!isInternalSigningEnabled()) {
      return res.status(400).json({ error: "Internal signing not enabled" });
    }

    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ error: "Email is required" });
    }

    const signingSession = await db.selectOne<SigningSessions>(
      ctx,
      SigningSessionsDefinition.name,
      { id: req.params.id },
      {}
    );

    if (!signingSession) {
      return res.status(404).json({ error: "Signing session not found" });
    }

    if (signingSession.expired === true) {
      return res.status(400).json({ error: "Signing session is expired" });
    }

    if (signingSession.state === "signed") {
      return res.status(400).json({ error: "Document already signed" });
    }

    if (signingSession.recipient_role !== "signer") {
      return res.status(400).json({ error: "Recipient is not a signer" });
    }

    // Verify email matches the signing session recipient
    if (signingSession.recipient_email !== email) {
      return res.status(400).json({ error: "Email does not match recipient" });
    }

    const invoice = signingSession.invoice_snapshot as unknown as Invoices;

    if (!invoice) {
      return res.status(400).json({ error: "Invoice not found" });
    }

    if (invoice.type === "invoices") {
      return res.status(400).json({ error: "Cannot sign invoice" });
    }

    try {
      // Generate and send verification code
      const InternalAdapter = (await import("./adapters/internal/internal"))
        .default;
      const adapter = Services.SignatureSessions.documentSigner as InstanceType<
        typeof InternalAdapter
      >;

      // Get or create the e_sign_session
      const { eSignSession } = await ensureESignSession(
        ctx,
        signingSession,
        adapter,
        invoice
      );

      if (!eSignSession) {
        return res
          .status(500)
          .json({ error: "Failed to create signing session" });
      }

      await adapter.requestVerificationCode(ctx, eSignSession.token);

      res.json({ success: true });
    } catch (error: any) {
      console.error("Request verification error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  /**
   * Verify code and sign document for internal signing
   * POST /:id/verify-and-sign
   * Body: { code: string, signatureBase64: string, options: any[], metadata: any }
   */
  router.post("/:id/verify-and-sign", async (req, res) => {
    let ctx = Ctx.get(req)!.context;
    const db = await platform.Db.getService();

    if (!isInternalSigningEnabled()) {
      return res.status(400).json({ error: "Internal signing not enabled" });
    }

    const { code, accessToken, signatureBase64, options, metadata, reference } =
      req.body;

    if (!signatureBase64) {
      return res.status(400).json({ error: "Signature required" });
    }

    if (!code && !accessToken) {
      return res
        .status(400)
        .json({ error: "Verification code or access token required" });
    }

    let signingSession = await db.selectOne<SigningSessions>(
      ctx,
      SigningSessionsDefinition.name,
      { id: req.params.id },
      {}
    );

    if (!signingSession) {
      return res.status(404).json({ error: "Signing session not found" });
    }

    if (signingSession.expired === true) {
      return res.status(400).json({ error: "Signing session is expired" });
    }

    if (signingSession.state === "signed") {
      return res.status(400).json({ error: "Document already signed" });
    }

    const invoice = signingSession.invoice_snapshot as unknown as Invoices;

    if (!invoice) {
      return res.status(400).json({ error: "Invoice not found" });
    }

    if (invoice.type === "invoices") {
      return res.status(400).json({ error: "Cannot sign invoice" });
    }

    try {
      const adapter = Services.SignatureSessions.documentSigner as InstanceType<
        typeof InternalAdapter
      >;

      // Get or lazily create the e_sign_session (a signer who pre-validates via
      // the email link may never have gone through the request-verification step)
      const ensured = await ensureESignSession(
        ctx,
        signingSession,
        adapter,
        invoice
      );
      signingSession = ensured.signingSession;
      const eSignSession = ensured.eSignSession;
      if (!eSignSession) {
        return res.status(404).json({ error: "Internal session not found" });
      }

      // Two ways to prove identity:
      //  - a valid access token from the email link pre-validates the session
      //    (proof of mailbox ownership) and skips the email code entirely;
      //  - otherwise fall back to the email verification code (OTP).
      const hasValidAccessToken = isValidAccessToken(
        signingSession.access_token,
        accessToken
      );

      if (hasValidAccessToken) {
        await adapter.markVerified(eSignSession.token);
      } else {
        const isValid = await adapter.verifyCode(eSignSession.token, code);
        if (!isValid) {
          return res.status(400).json({ error: "Code invalide ou expiré" });
        }
      }

      // Save optional lines selected by the signer BEFORE generating PDF
      await saveInvoiceOptions(ctx, invoice, options, reference);

      // Upload the PDF if not already uploaded and extract signature position
      if (!eSignSession.document_pdf) {
        const { pdf, positions } = await generatePdf(
          { ...ctx, client_id: invoice.client_id },
          invoice,
          {
            checkedIndexes: options
              ? Object.fromEntries(
                  options.map((o: any, index: number) => [
                    index.toString(),
                    o.optional_checked,
                  ])
                )
              : undefined,
          }
        );
        await adapter.uploadDocument(eSignSession.document_id, pdf);

        // Set signature position from PDF parsing
        const signaturePosition = positions.find(
          (p) => p.label === "SIGNATURE"
        );
        if (signaturePosition) {
          const document = await adapter.getSigningSession(
            eSignSession.document_id
          );
          await adapter.addField({
            document,
            position: signaturePosition,
          });
        }
      }

      // Sign the document
      await adapter.signDocument(eSignSession.token, signatureBase64, metadata);

      // From now on the system must be used to do several operations
      ctx = {
        ...ctx,
        client_id: invoice.client_id,
        role: "SYSTEM",
      };

      // Update the signing session state
      const updatedSession = await updateSigningSession(ctx, {
        ...signingSession,
        state: "signed",
        external_id: eSignSession.document_id,
      });

      // Expire other signing sessions for this invoice
      await expireOtherSigningSessions(ctx, [updatedSession]);

      // Send confirmation emails
      await sendSigningConfirmationEmails(ctx, invoice, updatedSession);

      // Create timeline event
      await createSigningTimelineEvent(ctx, invoice, updatedSession);

      res.json({ success: true });
    } catch (error: any) {
      console.error("Verify and sign error:", error);
      res.status(500).json({ error: error.message });
    }
  });
};

const cleanSigningSession = (session: SigningSessions) => {
  if (session.invoice_snapshot) {
    (session.invoice_snapshot as unknown as Invoices).notes = "";
    (session.invoice_snapshot as unknown as Invoices).name = "";
  }

  // Never expose the secret access token through the public API: the legitimate
  // recipient already holds it in their email link, and returning it here would
  // let anyone who merely knows the session id bypass the verification step.
  if (session.access_token) {
    session.access_token = "";
  }

  return session;
};

/**
 * Ensures the internal e_sign_session backing this signing session exists,
 * lazily creating it (and persisting external_id / recipient_token) if needed.
 * Returns the resolved e_sign_session and the possibly-updated signing session.
 */
const ensureESignSession = async (
  ctx: any,
  signingSession: SigningSessions,
  adapter: InstanceType<typeof InternalAdapter>,
  invoice: Invoices
) => {
  let eSignSession = await adapter.getSigningSessionBySigningSessionId(
    signingSession.id
  );

  if (!eSignSession) {
    const documentToSign = await adapter.addDocumentToSign({
      signingSessionId: signingSession.id,
      title: invoice.reference,
      reference: signingSession.id,
      recipients: [
        {
          name: "Signer",
          email: signingSession.recipient_email,
        },
      ],
      subject: "",
      message: "",
      redirectUrl: config
        .get<string>("signature.webhook.signed")
        .replace(":signing-session", signingSession.id),
    });

    signingSession = await updateSigningSession(ctx, {
      ...signingSession,
      external_id: documentToSign.id,
      recipient_token: documentToSign.recipients[0].token,
      state: "sent",
    });

    eSignSession = await adapter.getSigningSessionBySigningSessionId(
      signingSession.id
    );
  }

  return { eSignSession, signingSession };
};
