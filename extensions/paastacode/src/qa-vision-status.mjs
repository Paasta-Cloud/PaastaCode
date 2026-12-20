export const qaVisionStatusCodes=Object.freeze([
 "qa-vision-ok","qa-vision-unavailable","qa-vision-desktop-required","qa-vision-subscription-required",
 "qa-vision-preview-required","qa-vision-preview-invalid","qa-vision-preview-start-denied","qa-vision-preview-ambiguous","qa-vision-preview-start-failed","qa-vision-no-preview","qa-vision-capture-failed",
 "qa-vision-catalogue-unavailable","qa-vision-no-model","qa-vision-offer-changed","qa-vision-state-unavailable",
 "qa-vision-session-required","qa-vision-busy","qa-vision-timeout","qa-vision-denied","qa-vision-expired",
 "qa-vision-cancelled","qa-vision-provider-failed","qa-vision-provider-http-error","qa-vision-provider-connect-error",
 "qa-vision-provider-response-shape","qa-vision-provider-output-limit",
]);
const reviewErrorCode=Object.freeze({
 qa_vision_invalid_image:"qa-vision-capture-failed",
 qa_vision_catalogue_unavailable:"qa-vision-catalogue-unavailable",
 qa_vision_no_verified_model:"qa-vision-no-model",
 qa_vision_offer_changed:"qa-vision-offer-changed",
 qa_vision_scope_ended:"qa-vision-cancelled",
 qa_vision_not_approved:"qa-vision-denied",
 qa_vision_busy:"qa-vision-busy",
 qa_vision_already_offered:"qa-vision-busy",
 qa_vision_timeout:"qa-vision-timeout",
 qa_vision_provider_http_error:"qa-vision-provider-http-error",
 qa_vision_provider_connect_error:"qa-vision-provider-connect-error",
 qa_vision_provider_response_shape:"qa-vision-provider-response-shape",
 qa_vision_provider_output_limit:"qa-vision-provider-output-limit",
});
export function qaVisionStatusForError(error){
 return Object.hasOwn(reviewErrorCode,error?.code)?reviewErrorCode[error.code]:"qa-vision-provider-failed";
}
