<?php

/**
 * Locks in the type information of ACE_Wind_Dashboard: every method documents itself and declares a return
 * type, and every parameter is natively typed unless it is deliberately "mixed" (listed below with the reason).
 */
class TypeContractTest extends ACE_Wind_TestCase
{

	/**
	 * Parameters that intentionally have no native type, because the value really can be several types
	 * (PHP 7.4 has no union types) or comes straight from untrusted input. Each is documented with @param.
	 */
	private const MIXED_PARAMS = array(
		'shortcode'        => array('atts'),   // WordPress passes '' when a shortcode has no attributes, else an array.
		'sanitize'         => array('in'),     // Whatever the form submitted; normalised to an array inside.
		'upstream_message' => array('body'),   // json_decode() output: array, scalar or null.
		'to_iso'           => array('v'),      // Epoch seconds (int or numeric string) or date text.
		'detect_ts'        => array('raw'),    // The API's integer timestamp: int, float or numeric string.
		'norm_ts'          => array('t'),      // As above.
		'fmt_utc'          => array('unix'),   // int or float seconds.
	);

	/**
	 * Methods that deliberately have no native return type: they return either an array or a WP_Error, which
	 * PHP 7.4 cannot express (no union types). Their docblocks state the union.
	 */
	private const UNION_RETURNS = array('upstream', 'get_catalogue');

	/** @return ReflectionMethod[] */
	private function methods()
	{
		return (new ReflectionClass(ACE_Wind_Dashboard::class))->getMethods();
	}

	public function test_every_method_has_a_docblock()
	{
		foreach ($this->methods() as $m) {
			$this->assertNotFalse($m->getDocComment(), $m->getName() . '() has no docblock');
		}
	}

	public function test_every_method_except_the_constructor_declares_a_return_type()
	{
		foreach ($this->methods() as $m) {
			if ('__construct' === $m->getName()) {
				continue;
			}
			if (in_array($m->getName(), self::UNION_RETURNS, true)) {
				$this->assertFalse($m->hasReturnType(), $m->getName() . '() is listed as a union return but is typed');
				continue;
			}
			$this->assertTrue($m->hasReturnType(), $m->getName() . '() has no return type');
		}
	}

	public function test_the_union_returns_are_documented_as_an_array_or_a_wp_error()
	{
		foreach (self::UNION_RETURNS as $method) {
			$doc = (string) (new ReflectionMethod(ACE_Wind_Dashboard::class, $method))->getDocComment();
			$this->assertMatchesRegularExpression('/@return\b[^\n]*\|WP_Error/', $doc, "$method() must document its |WP_Error return");
		}
	}

	public function test_every_parameter_is_natively_typed_unless_it_is_deliberately_mixed()
	{
		foreach ($this->methods() as $m) {
			foreach ($m->getParameters() as $p) {
				$allowed_untyped = in_array($p->getName(), self::MIXED_PARAMS[$m->getName()] ?? array(), true);
				if ($allowed_untyped) {
					$this->assertFalse($p->hasType(), $m->getName() . '($' . $p->getName() . ') is listed as mixed but is typed');
				} else {
					$this->assertTrue($p->hasType(), $m->getName() . '($' . $p->getName() . ') has no native type');
				}
			}
		}
	}

	public function test_the_mixed_parameters_are_documented_with_their_real_types()
	{
		foreach (self::MIXED_PARAMS as $method => $params) {
			$doc = (new ReflectionMethod(ACE_Wind_Dashboard::class, $method))->getDocComment();
			foreach ($params as $name) {
				$this->assertMatchesRegularExpression('/@param\s+[^$]+\$' . $name . '\b/', (string) $doc, "$method(\$$name) needs a typed @param");
			}
		}
	}

	public function test_every_typed_parameter_with_a_docblock_param_line_is_consistent_in_name()
	{
		foreach ($this->methods() as $m) {
			preg_match_all('/@param\s+[^$]+?&?\$(\w+)/', (string) $m->getDocComment(), $found);
			$real = array_map(function ($p) {
				return $p->getName();
			}, $m->getParameters());
			foreach ($found[1] as $documented) {
				$this->assertContains($documented, $real, $m->getName() . '() documents a parameter that does not exist: $' . $documented);
			}
		}
	}

	public function test_the_instance_property_is_typed_and_a_nullable_self()
	{
		$t = (new ReflectionProperty(ACE_Wind_Dashboard::class, 'instance'))->getType();
		$this->assertNotNull($t);
		$this->assertTrue($t->allowsNull());
		$this->assertContains($t->getName(), array('self', 'ACE_Wind_Dashboard'));
	}

	public function test_specific_return_types()
	{
		$expect = array(
			'instance' => array('self', 'ACE_Wind_Dashboard'),
			'opts' => 'array',
			'shortcode' => 'string',
			'rest_data' => 'WP_REST_Response',
			'rest_catalogue' => 'WP_REST_Response',
			'detect_ts' => '?array',
			'diagnose' => 'array',
			'sanitize' => 'array',
			'register_assets' => 'void',
			'handle_clear_cache' => 'void',
			'merge_page' => 'void',
			'norm_ts' => 'float',
		);
		foreach ($expect as $method => $type) {
			$rt  = (new ReflectionMethod(ACE_Wind_Dashboard::class, $method))->getReturnType();
			$got = ($rt->allowsNull() && 'void' !== $rt->getName() ? '?' : '') . $rt->getName();
			if (is_array($type)) {
				$this->assertContains($got, $type, "$method() return type");
			} else {
				$this->assertSame($type, $got, "$method() return type");
			}
		}
	}

	public function test_the_constants_are_documented()
	{
		foreach (array('VERSION', 'OPT', 'NS', 'MAX_POINTS', 'MAX_PAGES', 'FILETIME_EPOCH') as $c) {
			$this->assertNotFalse((new ReflectionClassConstant(ACE_Wind_Dashboard::class, $c))->getDocComment(), "$c has no docblock");
		}
	}

	public function test_the_class_docblock_defines_the_shapes_the_methods_refer_to()
	{
		$doc = (new ReflectionClass(ACE_Wind_Dashboard::class))->getDocComment();
		foreach (array('Options', 'Resolution', 'FieldInfo', 'AssetInfo', 'FamilyInfo', 'Catalogue', 'Candidate', 'DiagnosisFailure', 'DiagnosisSuccess', 'Diagnosis') as $shape) {
			$this->assertMatchesRegularExpression('/@phpstan-type\s+' . $shape . '\b/', $doc, "shape $shape is not defined");
		}
	}

	public function test_the_code_stays_compatible_with_php_7_4()
	{
		// The plugin header promises PHP 7.4: no union types, native "mixed", constructor promotion, match, nullsafe or named arguments.
		$src = file_get_contents(dirname(__DIR__, 2) . '/ace-wind-dashboard.php');
		$this->assertDoesNotMatchRegularExpression('/function\s+\w+\([^)]*\b\w+\|\w+\s+\$/', $src, 'union type in a parameter');
		$this->assertDoesNotMatchRegularExpression('/\)\s*:\s*\??\w+\|\w+/', $src, 'union return type');
		$this->assertDoesNotMatchRegularExpression('/\bmatch\s*\(/', $src);
		$this->assertDoesNotMatchRegularExpression('/\?->/', $src);
		$this->assertDoesNotMatchRegularExpression('/\)\s*:\s*mixed\b/', $src);
		$this->assertMatchesRegularExpression('/Requires PHP:\s+7\.4/', $src);
	}
}
