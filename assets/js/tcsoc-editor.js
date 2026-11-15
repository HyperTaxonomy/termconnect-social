/**
 * TermConnect Social — block editor integration.
 *
 * Hand-authored against the wp.* globals (no build step). Provides:
 *  - Rich-text format types for inline #hashtag and @mention anchors.
 *  - Autocompleters: # (hashtag terms), @ (mention terms + local users in one
 *    list).
 *  - A toolbar popover for per-instance network selection: which networks a
 *    hashtag links to, and which of a mention's configured profiles to show.
 *    (Mention handles themselves are configured on the term's edit screen.)
 *
 * Tokens are anchors carrying data-tcsoc-tax / data-tcsoc-term / data-tcsoc-name /
 * data-tcsoc-networks. The server reconciles a post's terms from these on save and
 * renders the network links/badges on the front end.
 */
( function ( wp ) {
	'use strict';

	if ( ! wp || ! wp.richText || ! wp.element || ! wp.blockEditor || ! wp.components ) {
		return;
	}

	var el = wp.element.createElement;
	var Fragment = wp.element.Fragment;
	var useState = wp.element.useState;
	var useEffect = wp.element.useEffect;
	var useRef = wp.element.useRef;
	var registerFormatType = wp.richText.registerFormatType;
	var applyFormat = wp.richText.applyFormat;
	var getActiveFormat = wp.richText.getActiveFormat;
	var sliceValue = wp.richText.slice;
	var getTextContent = wp.richText.getTextContent;
	var useAnchor = wp.richText.useAnchor;
	var insert = wp.richText.insert;
	var RichTextToolbarButton = wp.blockEditor.RichTextToolbarButton;
	var Popover = wp.components.Popover;
	var CheckboxControl = wp.components.CheckboxControl;
	var Button = wp.components.Button;
	var Spinner = wp.components.Spinner;
	var __ = wp.i18n.__;
	var sprintf = wp.i18n.sprintf;
	var apiFetch = wp.apiFetch;
	var addFilter = wp.hooks.addFilter;

	var data = window.tcsocEditor || {};
	var NETWORKS = data.networks || [];
	var TAXONOMIES = data.taxonomies || {};
	var HASHTAG_TAX = TAXONOMIES.hashtag;
	var MENTION_TAX = TAXONOMIES.mention;

	var HASHTAG_FORMAT = 'termconnect-social/hashtag';
	var MENTION_FORMAT = 'termconnect-social/mention';

	// Shared format settings — reused for registration and for useAnchor(), which
	// positions each popover against the token's element (works inside the editor
	// iframe, where a raw window selection would not).
	var TOKEN_ATTRIBUTES = {
		url: 'href',
		tax: 'data-tcsoc-tax',
		termId: 'data-tcsoc-term',
		name: 'data-tcsoc-name',
		networks: 'data-tcsoc-networks',
		userId: 'data-tcsoc-user-id',
	};
	var HASHTAG_SETTINGS = { tagName: 'a', className: 'tcsoc-hashtag', attributes: TOKEN_ATTRIBUTES };
	var MENTION_SETTINGS = { tagName: 'a', className: 'tcsoc-mention', attributes: TOKEN_ATTRIBUTES };

	// Resolve a Popover anchor at the active token. useAnchor is a hook, so it is
	// always called when available (the availability is constant per environment);
	// it returns undefined-safe values when there is no active format.
	function tokenAnchor( contentRef, settings ) {
		if ( ! useAnchor ) {
			return undefined;
		}
		return useAnchor( {
			editableContentElement: contentRef ? contentRef.current : null,
			settings: settings,
		} );
	}

	// ---------------------------------------------------------------------
	// Icons
	// ---------------------------------------------------------------------

	// A 24x24 SVG glyph (#, @) so the toolbar button occupies the same icon box
	// as Dashicons and stays aligned with the other format buttons. There is no
	// Dashicon for # or @, so an SVG is the only consistent option.
	function glyphIcon( ch ) {
		return el( 'svg', {
			width: 24,
			height: 24,
			viewBox: '0 0 24 24',
			xmlns: 'http://www.w3.org/2000/svg',
			focusable: 'false',
			'aria-hidden': 'true',
		}, el( 'text', {
			x: 12,
			y: 13,
			'text-anchor': 'middle',
			'dominant-baseline': 'central',
			'font-size': 18,
			'font-weight': 700,
			fill: 'currentColor',
		}, ch ) );
	}

	// A network's icon for the popover: the bundled brand SVG tinted with its brand
	// color when available, else the Dashicon (also tinted). Mirrors the front end.
	function netIconEl( n ) {
		var style = ( n && n.color ) ? { color: n.color } : undefined;
		if ( n && n.svg ) {
			return el( 'span', {
				className: 'tcsoc-icon',
				style: style,
				'aria-hidden': 'true',
				dangerouslySetInnerHTML: { __html: n.svg },
			} );
		}
		return el( 'span', {
			className: 'dashicons ' + ( ( n && n.icon ) || 'dashicons-admin-links' ),
			style: style,
			'aria-hidden': 'true',
		} );
	}

	// A popover row: checkbox first, then the network icon, then the label text
	// (a handle/"handle (Name)"/"Name @ Site" for mentions, the network name for
	// hashtags). Clicking the icon/text toggles too.
	function netCheckRow( n, checked, onToggle ) {
		return el( 'div', { key: n.slug, className: 'tcsoc-net-row' },
			el( CheckboxControl, {
				label: '',
				checked: checked,
				onChange: function ( c ) { onToggle( c ); },
			} ),
			el( 'span', {
				className: 'tcsoc-net-click',
				onClick: function () { onToggle( ! checked ); },
			},
				netIconEl( n ),
				el( 'span', { className: 'tcsoc-net-text' }, n.label )
			)
		);
	}

	// ---------------------------------------------------------------------
	// Data helpers
	// ---------------------------------------------------------------------

	// WordPress stores non-Latin slugs percent-encoded (%d1%85...); show and compare them decoded.
	function decodeSlug( slug ) {
		try {
			return decodeURIComponent( slug || '' );
		} catch ( e ) {
			return slug || '';
		}
	}

	function networksFor( tax ) {
		return NETWORKS.filter( function ( n ) {
			return n.supports.indexOf( tax ) >= 0;
		} );
	}

	function api( path, opts ) {
		opts = opts || {};
		// A REST path, not a URL: apiFetch builds the request for the site's permalink
		// setting (with Plain permalinks the route goes in ?rest_route=) and adds the nonce.
		return apiFetch( {
			path: '/termconnect-social/v1/' + path,
			method: opts.method || 'GET',
			data: opts.data,
		} );
	}

	function searchTerms( tax, q ) {
		return api( 'terms?tax=' + tax + '&q=' + encodeURIComponent( q || '' ) );
	}
	function searchUsers( q ) {
		return api( 'users?q=' + encodeURIComponent( q || '' ) );
	}
	function getHandles( id ) {
		return api( 'handles?term_id=' + id );
	}

	// Find the character range of the active format of $type around the caret.
	function activeRange( value, type ) {
		var formats = value.formats || [];
		var pos = ( null !== value.start && undefined !== value.start ) ? value.start : 0;

		function hasType( i ) {
			var f = formats[ i ] || [];
			for ( var k = 0; k < f.length; k++ ) {
				if ( f[ k ].type === type ) {
					return true;
				}
			}
			return false;
		}

		var i = pos;
		if ( ! hasType( i ) && hasType( i - 1 ) ) {
			i = i - 1;
		}
		if ( ! hasType( i ) ) {
			return null;
		}
		var s = i;
		while ( s > 0 && hasType( s - 1 ) ) {
			s--;
		}
		var e = i;
		while ( e < formats.length && hasType( e ) ) {
			e++;
		}
		return { start: s, end: e };
	}

	function selectedNetworkList( attrs, tax ) {
		var all = networksFor( tax ).map( function ( n ) { return n.slug; } );
		var raw = ( attrs && attrs.networks ) || '*';
		if ( '' === raw || '*' === raw ) {
			return all;
		}
		return raw.split( ',' ).filter( Boolean );
	}

	function networksToAttr( list, tax ) {
		var all = networksFor( tax ).map( function ( n ) { return n.slug; } );
		return ( list.length === all.length ) ? '*' : list.join( ',' );
	}

	// ---------------------------------------------------------------------
	// Selection → token helpers
	// ---------------------------------------------------------------------

	// True when the current selection is non-collapsed (some text is highlighted).
	function hasSelection( value ) {
		return !! value && null != value.start && null != value.end && value.start !== value.end;
	}

	// True when any of `types` appears anywhere across the selection, or is active at
	// a collapsed caret. Used to keep our tools out of plain links and off other tokens.
	function formatInSelection( value, types ) {
		if ( ! value ) {
			return false;
		}
		var s = ( null != value.start ) ? value.start : 0;
		var e = ( null != value.end ) ? value.end : s;
		if ( s === e ) {
			for ( var t = 0; t < types.length; t++ ) {
				if ( getActiveFormat( value, types[ t ] ) ) {
					return true;
				}
			}
			return false;
		}
		var formats = value.formats || [];
		for ( var i = s; i < e; i++ ) {
			var fs = formats[ i ] || [];
			for ( var k = 0; k < fs.length; k++ ) {
				if ( types.indexOf( fs[ k ].type ) >= 0 ) {
					return true;
				}
			}
		}
		return false;
	}

	// A "word char" for token purposes: a Unicode letter, mark, digit, or underscore —
	// so scanning stops at whitespace, punctuation, brackets, shortcode delimiters, and
	// the start/end of the body, not just at spaces. \p{M} (combining marks) is included
	// so decomposed/NFD accented text isn't treated as a boundary mid-grapheme.
	function isWordChar( ch ) {
		return '' !== ch && /[\p{L}\p{M}\p{N}_]/u.test( ch );
	}

	// The full Unicode character ending at `end` (exclusive), treating a surrogate
	// pair as one character so a supplementary-plane letter/digit isn't split in half
	// when scanning backward one character at a time.
	function charBefore( text, end ) {
		if ( end >= 2 ) {
			var lo = text.charCodeAt( end - 1 );
			var hi = text.charCodeAt( end - 2 );
			if ( lo >= 0xDC00 && lo <= 0xDFFF && hi >= 0xD800 && hi <= 0xDBFF ) {
				return text.slice( end - 2, end );
			}
		}
		return text.slice( end - 1, end );
	}

	// The full Unicode character starting at `start`, treating a surrogate pair as
	// one character so a supplementary-plane letter/digit isn't split in half when
	// scanning forward one character at a time.
	function charAfter( text, start ) {
		if ( start + 1 < text.length ) {
			var hi = text.charCodeAt( start );
			var lo = text.charCodeAt( start + 1 );
			if ( hi >= 0xD800 && hi <= 0xDBFF && lo >= 0xDC00 && lo <= 0xDFFF ) {
				return text.slice( start, start + 2 );
			}
		}
		return text.slice( start, start + 1 );
	}

	// Shared boundary walk used by resolveTokenRange() and precedingTrigger(): trims
	// selected whitespace, snaps both edges out to the surrounding word (Unicode
	// code-point aware, so a character is never split mid-surrogate-pair), then drops
	// any remaining leading characters that are neither a word char nor a trigger
	// (e.g. '(', ','). Trailing characters are kept — a mention may legitimately end in
	// punctuation ("C#") or contain "@" ("@user@host"). Returns { s, e }, with s >= e
	// when there is nothing left to anchor a token to.
	function snapToWordBoundary( text, selStart, selEnd ) {
		var len = text.length;
		var s = selStart, e = selEnd;
		while ( s < e && /\s/.test( text.charAt( s ) ) ) { s++; }
		while ( e > s && /\s/.test( text.charAt( e - 1 ) ) ) { e--; }
		while ( s > 0 ) {
			var cb = charBefore( text, s );
			if ( ! isWordChar( cb ) ) { break; }
			s -= cb.length;
		}
		while ( e < len ) {
			var ca = charAfter( text, e );
			if ( ! isWordChar( ca ) ) { break; }
			e += ca.length;
		}
		while ( s < e ) {
			var cs = charAfter( text, s );
			if ( isWordChar( cs ) || '#' === cs || '@' === cs ) { break; }
			s += cs.length;
		}
		return { s: s, e: e };
	}

	// Resolve the token range for a selection via snapToWordBoundary(), then detect a
	// matching trigger (#/@) already there so it is reused, not duplicated.
	// `singleWord` caps the token to the first word (hashtags may not contain spaces or
	// punctuation); mentions may span words. Returns { start, end, name, insert } or
	// null when there is nothing to wrap.
	function resolveTokenRange( text, selStart, selEnd, trigger, singleWord ) {
		var len = text.length;
		var bounds = snapToWordBoundary( text, selStart, selEnd );
		var s = bounds.s, e = bounds.e;
		if ( s >= e ) {
			return null;
		}

		// For mentions, walk back through any "word@" pair that is itself preceded by
		// more word characters (a Mastodon-style user@host run) so only the construct's
		// own leading trigger is treated as the trigger — not an internal @ separator
		// that happens to sit right before a partial selection (e.g. selecting just
		// "host" out of "@user@host" would otherwise be mistaken for "@host").
		if ( '@' === trigger ) {
			while ( s > 1 && '@' === text.charAt( s - 1 ) && isWordChar( charBefore( text, s - 1 ) ) ) {
				s -= 1;
				while ( s > 0 ) {
					var cb2 = charBefore( text, s );
					if ( ! isWordChar( cb2 ) ) { break; }
					s -= cb2.length;
				}
			}
		}

		var tokenStart, wordStart, needInsert;
		if ( text.charAt( s ) === trigger ) {
			// Selection already includes the matching trigger.
			tokenStart = s;
			wordStart = s + 1;
			needInsert = false;
		} else if ( s > 0 && text.charAt( s - 1 ) === trigger ) {
			// A matching trigger sits immediately before the word — reuse it.
			tokenStart = s - 1;
			wordStart = s;
			needInsert = false;
		} else if ( '#' === text.charAt( s ) || '@' === text.charAt( s ) ||
			( s > 0 && ( '#' === text.charAt( s - 1 ) || '@' === text.charAt( s - 1 ) ) ) ) {
			// The other tool's trigger is adjacent (e.g. @ before the word while using the
			// # tool): refuse rather than produce "@#word". The button is disabled here too.
			return null;
		} else {
			tokenStart = s;
			wordStart = s;
			needInsert = true;
		}

		var wordEnd = e;
		if ( singleWord ) {
			// Cap to the first word: stop at the first non-word char after the word start.
			var w = wordStart;
			while ( w < len ) {
				var cw = charAfter( text, w );
				if ( ! isWordChar( cw ) ) { break; }
				w += cw.length;
			}
			wordEnd = w;
		}
		var name = text.slice( wordStart, wordEnd ).trim();
		if ( '' === name ) {
			return null;
		}
		return { start: tokenStart, end: wordEnd, name: name, insert: needInsert };
	}

	// The trigger (#/@) adjacent to the word a selection resolves to, or '' if none.
	// Used to disable one tool when the other's trigger is already present, preventing
	// "@#word" / "#@word".
	function precedingTrigger( text, selStart, selEnd ) {
		var bounds = snapToWordBoundary( text, selStart, selEnd );
		var s = bounds.s, e = bounds.e;
		if ( s >= e ) {
			return '';
		}
		if ( '#' === text.charAt( s ) || '@' === text.charAt( s ) ) {
			return text.charAt( s );
		}
		if ( s > 0 && ( '#' === text.charAt( s - 1 ) || '@' === text.charAt( s - 1 ) ) ) {
			return text.charAt( s - 1 );
		}
		return '';
	}

	// Build the token value for the current plain-text selection using the resolved word
	// range: reuse a trigger already present or insert one, and wrap the range as our
	// format. The term is resolved/created server-side on save. Returns null when there
	// is nothing to wrap.
	function buildStagedToken( value, format, tax, trigger, singleWord ) {
		if ( ! hasSelection( value ) ) {
			return null;
		}
		var r = resolveTokenRange( value.text || '', value.start, value.end, trigger, singleWord );
		if ( ! r ) {
			return null;
		}
		var working = value;
		var tokenEnd = r.end;
		if ( r.insert ) {
			working = insert( value, trigger, r.start, r.start );
			tokenEnd = r.end + 1;
		}
		var applied = applyFormat( working, {
			type: format,
			attributes: { tax: tax, termId: '', name: r.name, networks: '*', url: '#' },
		}, r.start, tokenEnd );
		// Select the whole token so its format becomes active and the popover opens.
		return Object.assign( {}, applied, { start: r.start, end: tokenEnd } );
	}

	// ---------------------------------------------------------------------
	// Token popover state, shared by the hashtag and mention formats
	// ---------------------------------------------------------------------

	/**
	 * State and handlers for a token format's toolbar button and settings popover.
	 *
	 * The popover opens on its own while the caret is inside a token (like the core
	 * Link UI) until dismissed. The button either toggles that popover or, on a
	 * plain-text selection, stages a new token: the token is inserted at once, and
	 * stays revertible until Apply, so Escape or moving away restores the text.
	 *
	 * @param {Object}  props        The format edit component's props.
	 * @param {string}  format       This format's name.
	 * @param {string}  kind         HASHTAG_TAX or MENTION_TAX.
	 * @param {string}  trigger      This format's trigger character.
	 * @param {string}  otherTrigger The other format's trigger, which disables the button
	 *                               when it already prefixes the word ("@#word").
	 * @param {boolean} wrapWord     Passed to buildStagedToken().
	 * @return {Object} { open, isStaging, disabled, commitStage, closePopover, onButton }.
	 */
	function useTokenPopover( props, format, kind, trigger, otherTrigger, wrapWord ) {
		var isActive = props.isActive;
		var value = props.value;
		var onChange = props.onChange;
		var dismissedState = useState( false );
		var dismissed = dismissedState[ 0 ];
		var setDismissed = dismissedState[ 1 ];
		// While staging a token created from a selection, stagingRef holds the
		// pre-staging value so Escape/click-away can revert (insert + wrap + selection)
		// in one shot; isStaging drives the Apply button. A ref (not just state) makes
		// the commit/cancel check race-free against the Popover's onClose.
		var stagingRef = useRef( null );
		var stagingState = useState( false );
		var isStaging = stagingState[ 0 ];
		var setIsStaging = stagingState[ 1 ];
		// Keeps the latest onChange reachable from the unmount-cleanup effect
		// below without retriggering it (that effect's deps must stay empty —
		// it has to run its cleanup only once, on actual unmount).
		var onChangeRef = useRef( onChange );
		onChangeRef.current = onChange;

		// Reset the dismissed flag on leaving the token.
		useEffect( function () {
			if ( ! isActive ) {
				setDismissed( false );
			}
		}, [ isActive ] );
		var open = isActive && ! dismissed;

		function cancelStage() {
			var original = stagingRef.current;
			if ( null === original ) {
				return;
			}
			stagingRef.current = null;
			setIsStaging( false );
			onChange( original );
		}

		// The Popover is only rendered while `open` is true; moving the caret off
		// the staged token — even to elsewhere in the very same paragraph — makes
		// `isActive`, and so `open`, false, which removes the Popover element
		// directly, WITHOUT its own onClose ever running. Catch that transition
		// here instead; this fires on every path that closes the popover while
		// the component stays mounted.
		useEffect( function () {
			if ( ! open && null !== stagingRef.current ) {
				cancelStage();
			}
		}, [ open ] );

		// If the selection leaves this block entirely while a token is still
		// staged (e.g. the caret moves to a different block or the title), the
		// toolbar button — and with it the whole component — unmounts, so the
		// effect above never gets to run either. Catch that case on unmount the
		// same way, but via the ref (setIsStaging would warn on an unmounted
		// component; onChange alone is enough to revert the content).
		useEffect( function () {
			return function () {
				if ( null !== stagingRef.current ) {
					onChangeRef.current( stagingRef.current );
					stagingRef.current = null;
				}
			};
		}, [] );

		// Escape cancels a staged token. The Popover doesn't take focus (focusOnMount
		// is off), so after the toolbar button is clicked focus stays in the toolbar,
		// or returns to the text, and the Popover's onClose never sees the key. Listen
		// in the capture phase on the editor's page and, when the editor canvas is an
		// iframe, on its document too, while a token is staged.
		useEffect( function () {
			var node = props.contentRef && props.contentRef.current;
			if ( ! isStaging ) {
				return;
			}
			var docs = [ document ];
			if ( node && node.ownerDocument !== document ) {
				docs.push( node.ownerDocument );
			}
			function onKeyDown( event ) {
				if ( 'Escape' !== event.key || null === stagingRef.current ) {
					return;
				}
				event.preventDefault();
				event.stopPropagation();
				var original = stagingRef.current;
				stagingRef.current = null;
				setIsStaging( false );
				onChangeRef.current( original );
			}
			docs.forEach( function ( doc ) {
				doc.addEventListener( 'keydown', onKeyDown, true );
			} );
			return function () {
				docs.forEach( function ( doc ) {
					doc.removeEventListener( 'keydown', onKeyDown, true );
				} );
			};
		}, [ isStaging ] );

		// Disabled when the selection sits in a plain link (our anchor can't coexist —
		// remove the link first) or any other existing anchor, when the other format's
		// trigger already prefixes the word, and when there's nothing to act on.
		// Enabled to EDIT our token (isActive) or STAGE one from plain text.
		var linkActive = formatInSelection( value, [ 'core/link' ] );
		var overlapsAnchor = formatInSelection( value, [ 'core/link', HASHTAG_FORMAT, MENTION_FORMAT ] );
		var otherPrefix = hasSelection( value ) && otherTrigger === precedingTrigger( value.text || '', value.start, value.end );
		var disabled = linkActive || ( ! isActive && ( ! hasSelection( value ) || overlapsAnchor || otherPrefix ) );

		function commitStage() {
			stagingRef.current = null;
			setIsStaging( false );
			setDismissed( true );
		}
		// Escape or a click away: revert a staged token, or just close the popover.
		function closePopover() {
			if ( null !== stagingRef.current ) {
				cancelStage();
			} else {
				setDismissed( true );
			}
		}
		function onButton() {
			if ( disabled ) {
				return;
			}
			if ( isActive ) {
				setDismissed( ! dismissed );
				return;
			}
			var staged = buildStagedToken( value, format, kind, trigger, wrapWord );
			if ( ! staged ) {
				return;
			}
			stagingRef.current = value;
			setIsStaging( true );
			setDismissed( false );
			onChange( staged );
		}

		return {
			open: open,
			isStaging: isStaging,
			disabled: disabled,
			commitStage: commitStage,
			closePopover: closePopover,
			onButton: onButton,
		};
	}

	// ---------------------------------------------------------------------
	// Hashtag format: per-instance network selection
	// ---------------------------------------------------------------------

	function HashtagEdit( props ) {
		var isActive = props.isActive;
		var value = props.value;
		var onChange = props.onChange;
		var attrs = props.activeAttributes || {};
		var popover = useTokenPopover( props, HASHTAG_FORMAT, HASHTAG_TAX, '#', '@', true );
		var open = popover.open;
		var isStaging = popover.isStaging;
		var disabled = popover.disabled;
		var commitStage = popover.commitStage;
		var closePopover = popover.closePopover;
		var onButton = popover.onButton;

		var nets = networksFor( HASHTAG_TAX );

		function applyNetworks( list ) {
			var range = activeRange( value, HASHTAG_FORMAT );
			if ( ! range ) {
				return;
			}
			var active = getActiveFormat( value, HASHTAG_FORMAT );
			var current = ( active && active.attributes ) || attrs || {};
			var next = Object.assign( {}, current, { networks: networksToAttr( list, HASHTAG_TAX ) } );
			onChange( applyFormat( value, { type: HASHTAG_FORMAT, attributes: next }, range.start, range.end ) );
		}

		function toggle( slug, checked ) {
			var cur = selectedNetworkList( attrs, HASHTAG_TAX );
			var next = checked
				? cur.concat( [ slug ] )
				: cur.filter( function ( s ) { return s !== slug; } );
			applyNetworks( next );
		}

		var selected = selectedNetworkList( attrs, HASHTAG_TAX );
		var anchor = tokenAnchor( props.contentRef, HASHTAG_SETTINGS );

		return el( Fragment, null,
			el( RichTextToolbarButton, {
				icon: glyphIcon( '#' ),
				title: __( 'Hashtag', 'termconnect-social' ),
				isActive: isActive,
				disabled: disabled,
				onClick: onButton,
			} ),
			open ? el( Popover, {
				className: 'tcsoc-popover',
				anchor: anchor,
				placement: 'bottom-start',
				// Don't move focus into the panel on open (it auto-opens when the caret
				// enters a token); otherwise the first checkbox shows a focus ring.
				focusOnMount: false,
				onClose: closePopover,
			},
				el( 'div', { className: 'tcsoc-popover__inner' },
					el( 'strong', null, __( 'Link this hashtag to:', 'termconnect-social' ) ),
					nets.length ? nets.map( function ( n ) {
						return netCheckRow( n, selected.indexOf( n.slug ) >= 0, function ( c ) { toggle( n.slug, c ); } );
					} ) : el( 'p', null, __( 'No networks enabled.', 'termconnect-social' ) ),
					isStaging ? el( 'div', { className: 'tcsoc-popover__actions', style: { marginTop: '10px', textAlign: 'right' } },
						el( Button, { variant: 'primary', onClick: commitStage }, __( 'Apply', 'termconnect-social' ) )
					) : null
				)
			) : null
		);
	}

	// ---------------------------------------------------------------------
	// Mention format: per-instance profile selection (like hashtag networks)
	// ---------------------------------------------------------------------
	//
	// The popover lists the enabled mention networks for which this term already
	// has a configured handle, each with a checkbox, so an instance can be limited
	// to a subset — exactly like the hashtag popover. Handles themselves are set on
	// the term's edit screen (TermConnect External Links), not here.

	function MentionEdit( props ) {
		var isActive = props.isActive;
		var value = props.value;
		var onChange = props.onChange;
		var attrs = props.activeAttributes || {};
		var popover = useTokenPopover( props, MENTION_FORMAT, MENTION_TAX, '@', '#', false );
		var open = popover.open;
		var isStaging = popover.isStaging;
		var disabled = popover.disabled;
		var commitStage = popover.commitStage;
		var closePopover = popover.closePopover;
		var onButton = popover.onButton;
		// null = loading; otherwise an array of { slug, label, icon } for the
		// enabled mention networks that have a handle configured on this term.
		var netState = useState( null );
		var netList = netState[ 0 ];
		var setNetList = netState[ 1 ];

		var nets = networksFor( MENTION_TAX );

		function tokenName() {
			if ( attrs && attrs.name ) {
				return attrs.name;
			}
			try {
				var r = activeRange( value, MENTION_FORMAT );
				if ( r ) {
					return getTextContent( sliceValue( value, r.start, r.end ) ).replace( /^@/, '' );
				}
			} catch ( e ) {}
			return '';
		}

		// Bind the resolved term ID into the anchor so the instance stays linked by
		// stable ID, not just by display name.
		function writeTermId( id ) {
			if ( ! onChange ) {
				return;
			}
			try {
				var range = activeRange( value, MENTION_FORMAT );
				if ( ! range ) {
					return;
				}
				var active = getActiveFormat( value, MENTION_FORMAT );
				var current = ( active && active.attributes ) || attrs || {};
				onChange( applyFormat( value, {
					type: MENTION_FORMAT,
					attributes: Object.assign( {}, current, { termId: String( id ) } ),
				}, range.start, range.end ) );
			} catch ( e ) {}
		}

		// Load the term's configured handles and reduce them to selectable rows.
		useEffect( function () {
			if ( ! open ) {
				return;
			}
			setNetList( null );
			var name = tokenName();
			// Resolve from the CURRENT token's attributes: the caret may have moved to a
			// different mention token without this format component remounting.
			var attrId = attrs.termId ? parseInt( attrs.termId, 10 ) : 0;
			var idPromise;
			if ( attrId > 0 ) {
				idPromise = Promise.resolve( attrId );
			} else if ( name ) {
				idPromise = searchTerms( MENTION_TAX, name ).then( function ( terms ) {
					var match = ( terms || [] ).filter( function ( t ) {
						return ( t.name || '' ).toLowerCase() === name.toLowerCase();
					} )[ 0 ];
					return match ? match.id : 0;
				} );
			} else {
				idPromise = Promise.resolve( 0 );
			}
			idPromise.then( function ( id ) {
				if ( ! id ) {
					return [];
				}
				writeTermId( id );
				return getHandles( id );
			} ).then( function ( handles ) {
				var iconBy = {};
				nets.forEach( function ( n ) { iconBy[ n.slug ] = n; } );
				var list = ( handles || [] ).filter( function ( h ) {
					return h && h.handle;
				} ).map( function ( h ) {
					var def = iconBy[ h.network ] || {};
					return {
						slug: h.network,
						label: h.label || def.label || h.network,
						icon: h.icon || def.icon,
						svg: def.svg,
						color: def.color,
					};
				} );
				setNetList( list );
			} ).catch( function () { setNetList( [] ); } );
		}, [ open, attrs.termId, attrs.name ] );

		var allSlugs = ( netList || [] ).map( function ( n ) { return n.slug; } );

		function currentSelection() {
			var raw = ( attrs && attrs.networks ) || '*';
			if ( '' === raw || '*' === raw ) {
				return allSlugs.slice();
			}
			return raw.split( ',' ).filter( function ( s ) { return allSlugs.indexOf( s ) >= 0; } );
		}

		function writeSelection( list ) {
			var range = activeRange( value, MENTION_FORMAT );
			if ( ! range ) {
				return;
			}
			var active = getActiveFormat( value, MENTION_FORMAT );
			var current = ( active && active.attributes ) || attrs || {};
			var attrVal = ( list.length === allSlugs.length ) ? '*' : list.join( ',' );
			onChange( applyFormat( value, {
				type: MENTION_FORMAT,
				attributes: Object.assign( {}, current, { networks: attrVal } ),
			}, range.start, range.end ) );
		}

		function toggle( slug, checked ) {
			var cur = currentSelection();
			var next = checked
				? cur.concat( [ slug ] )
				: cur.filter( function ( s ) { return s !== slug; } );
			// Keep the admin-defined order.
			writeSelection( allSlugs.filter( function ( s ) { return next.indexOf( s ) >= 0; } ) );
		}

		var selected = currentSelection();
		var anchor = tokenAnchor( props.contentRef, MENTION_SETTINGS );

		return el( Fragment, null,
			el( RichTextToolbarButton, {
				icon: glyphIcon( '@' ),
				title: __( 'Mention', 'termconnect-social' ),
				isActive: isActive,
				disabled: disabled,
				onClick: onButton,
			} ),
			open ? el( Popover, {
				className: 'tcsoc-popover',
				anchor: anchor,
				placement: 'bottom-start',
				// Don't move focus into the panel on open (it auto-opens when the caret
				// enters a token); otherwise the first checkbox shows a focus ring.
				focusOnMount: false,
				onClose: closePopover,
			},
				el( 'div', { className: 'tcsoc-popover__inner' },
					el( 'strong', null, __( 'Link this mention to:', 'termconnect-social' ) ),
					( null === netList ) ? el( Spinner ) : null,
					( netList && netList.length ) ? netList.map( function ( n ) {
						return netCheckRow( n, selected.indexOf( n.slug ) >= 0, function ( c ) { toggle( n.slug, c ); } );
					} ) : null,
					( netList && ! netList.length ) ? el( 'p', { className: 'tcsoc-popover__hint' },
						__( 'No profiles are configured for this mention yet. Add them on the mention’s edit screen.', 'termconnect-social' )
					) : null,
					isStaging ? el( 'div', { className: 'tcsoc-popover__actions', style: { marginTop: '10px', textAlign: 'right' } },
						el( Button, { variant: 'primary', onClick: commitStage }, __( 'Apply', 'termconnect-social' ) )
					) : null
				)
			) : null
		);
	}

	// ---------------------------------------------------------------------
	// Format registration
	// ---------------------------------------------------------------------

	registerFormatType( HASHTAG_FORMAT, Object.assign( {}, HASHTAG_SETTINGS, {
		title: __( 'Hashtag', 'termconnect-social' ),
		edit: HashtagEdit,
	} ) );

	registerFormatType( MENTION_FORMAT, Object.assign( {}, MENTION_SETTINGS, {
		title: __( 'Mention', 'termconnect-social' ),
		edit: MentionEdit,
	} ) );

	// ---------------------------------------------------------------------
	// Autocompleters
	// ---------------------------------------------------------------------

	function hashtagElement( opt ) {
		var display = '#' + ( opt.slug || opt.name );
		return el( 'a', {
			className: 'tcsoc-hashtag',
			href: opt.url || '#',
			'data-tcsoc-tax': HASHTAG_TAX,
			'data-tcsoc-term': opt.id ? String( opt.id ) : '',
			'data-tcsoc-name': opt.id ? '' : opt.name,
			'data-tcsoc-networks': '*',
		}, display );
	}

	function mentionElement( opt ) {
		var display = '@' + ( opt.name || opt.slug );
		return el( 'a', {
			className: 'tcsoc-mention',
			href: opt.url || '#',
			'data-tcsoc-tax': MENTION_TAX,
			'data-tcsoc-term': opt.id ? String( opt.id ) : '',
			'data-tcsoc-name': opt.id ? '' : ( opt.name || opt.slug ),
			'data-tcsoc-networks': '*',
			// Carries the WordPress user ID for a local-user result (see
			// mentionCompleter() below), so the server can resolve/create the term by
			// that identity instead of by display-name text alone.
			'data-tcsoc-user-id': opt.userId ? String( opt.userId ) : '',
		}, display );
	}

	function hashtagCompleter() {
		return {
			name: 'termconnect-social/hashtag',
			className: 'tcsoc-autocompleter',
			triggerPrefix: '#',
			options: function ( query ) {
				return searchTerms( HASHTAG_TAX, query ).then( function ( terms ) {
					var opts = ( terms || [] ).map( function ( t ) {
						return { id: t.id, name: t.name, slug: decodeSlug( t.slug ), url: t.url };
					} );
					if ( query && ! opts.some( function ( o ) { return o.slug === query.toLowerCase(); } ) ) {
						opts.push( { id: 0, name: query, slug: '', url: '', isCreate: true } );
					}
					return opts;
				} );
			},
			getOptionLabel: function ( opt ) {
				return opt.isCreate
					/* translators: %s: hashtag name, without the # */
					? el( 'span', null, sprintf( __( 'Create #%s', 'termconnect-social' ), opt.name ) )
					: el( 'span', null, '#' + ( opt.slug || opt.name ) );
			},
			getOptionKeywords: function ( opt ) { return [ opt.name, opt.slug ]; },
			getOptionCompletion: function ( opt ) { return hashtagElement( opt ); },
			isDebounced: true,
		};
	}

	function mentionCompleter() {
		return {
			name: 'termconnect-social/mention',
			className: 'tcsoc-autocompleter',
			triggerPrefix: '@',
			options: function ( query ) {
				// One @ list combining our mention terms and local site users.
				return Promise.all( [
					searchTerms( MENTION_TAX, query ),
					searchUsers( query ),
				] ).then( function ( res ) {
					var terms = ( res[ 0 ] || [] ).map( function ( t ) {
						return { id: t.id, name: t.name, slug: decodeSlug( t.slug ), url: t.url };
					} );
					var users = ( res[ 1 ] || [] ).map( function ( u ) {
						// id is the (not yet created) term's id, which doesn't exist yet for a
						// local-user result — userId carries the real WP user id instead, so
						// the server can tie the new term to that person (see mentionElement()).
						return { id: 0, name: u.name, slug: decodeSlug( u.slug ), url: u.url, isUser: true, userId: u.id };
					} );
					var opts = terms.concat( users );
					if ( query && ! opts.length ) {
						opts.push( { id: 0, name: query, slug: '', url: '', isCreate: true } );
					}
					return opts;
				} );
			},
			getOptionLabel: function ( opt ) {
				if ( opt.isCreate ) {
					/* translators: %s: mention name, without the @ */
					return el( 'span', null, sprintf( __( 'Create @%s', 'termconnect-social' ), opt.name ) );
				}
				var label = opt.name || opt.slug;
				return el( 'span', null, opt.isUser
					/* translators: %s: name of a mention that is a site user, without the @ */
					? sprintf( __( '@%s · user', 'termconnect-social' ), label )
					: '@' + label );
			},
			getOptionKeywords: function ( opt ) { return [ opt.name, opt.slug ]; },
			getOptionCompletion: function ( opt ) { return mentionElement( opt ); },
			isDebounced: true,
		};
	}

	addFilter(
		'editor.Autocomplete.completers',
		'termconnect-social/completers',
		function ( completers ) {
			// Drop any existing @-trigger completer (WordPress core ships a user
			// mention completer that otherwise intercepts @, shows only users, and
			// inserts plain text). Ours inserts a linked mention format and also
			// suggests existing mention terms. Put ours first so it owns # and @.
			var others = ( completers || [] ).filter( function ( c ) {
				return ! c || c.triggerPrefix !== '@';
			} );
			return [ hashtagCompleter(), mentionCompleter() ].concat( others );
		}
	);
}( window.wp ) );
