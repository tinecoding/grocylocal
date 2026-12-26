<?php

namespace Grocy\Controllers;

use Psr\Http\Message\ResponseInterface as Response;
use Psr\Http\Message\ServerRequestInterface as Request;

class AppController extends BaseController
{
	public function App(Request $request, Response $response, array $args)
	{
		return $this->RenderPage($response, 'app');
	}
}
