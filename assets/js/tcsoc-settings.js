/**
 * TermConnect Social — admin settings: sortable network list and unsaved-changes guard.
 *
 * Makes the network list drag-to-reorder. The order is captured on submit from
 * the DOM order of the hidden tcsoc_order[] inputs, so no extra wiring is needed.
 */
( function ( $ ) {
	'use strict';

	$( function () {
		$( '.tcsoc-network-list' ).sortable( {
			handle: '.tcsoc-drag',
			axis: 'y',
			cursor: 'grabbing',
			placeholder: 'tcsoc-network-item tcsoc-dragging',
			forcePlaceholderSize: true,
		} );
	} );

	// Warn before leaving the page with unsaved changes in a form marked data-tcsoc-unsaved-guard.
	// The form's values are compared with those it had when the page finished loading, so
	// undoing an edit clears the warning. Submitting the form turns the warning off.
	$( window ).on( 'load', function () {
		var $forms = $( 'form[data-tcsoc-unsaved-guard]' );
		if ( ! $forms.length ) {
			return;
		}
		var baseline   = $forms.map( function () { return $( this ).serialize(); } ).get();
		var submitting = false;
		$forms.on( 'submit', function () { submitting = true; } );
		$( window ).on( 'beforeunload.tcsocUnsavedGuard', function ( e ) {
			if ( submitting ) {
				return;
			}
			var changed = $forms.toArray().some( function ( form, i ) { return $( form ).serialize() !== baseline[ i ]; } );
			if ( ! changed ) {
				return;
			}
			// Browsers show their own wording; the value only has to be non-empty.
			e.preventDefault();
			e.returnValue = true;
			return true;
		} );
	} );
}( jQuery ) );
