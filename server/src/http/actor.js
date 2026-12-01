'use strict';

const INSTALL_ID_HEADER = 'x-install-id';
const IF_MATCH_HEADER = 'if-match';
const USER_AGENT_HEADER = 'user-agent';
/** Longest user agent kept with a session row. */
const MAX_USER_AGENT_LENGTH = 512;

/**
 * Builds the plain "actor" object services receive instead of the Express
 * request (MVC: services never see req/res). It carries the authenticated
 * identity set by requireAuth plus the few request facts a service needs.
 * @param {import('express').Request} req Express request, after requireAuth when the route is protected.
 * @returns {{authUser:object|undefined,authSessionId:string|undefined,authRole:string|undefined,authEmailVerified:boolean|undefined,authDeleted:boolean,authMethod:string|undefined,installId:string|undefined,ifMatch:string|undefined,userAgent:string|null,ip:string}} Actor; identity fields are undefined on public routes.
 */
function actorFrom(req) {
  return {
    authUser: req.authUser,
    authSessionId: req.authSessionId,
    authRole: req.authRole,
    authEmailVerified: req.authEmailVerified,
    authDeleted: req.authDeleted === true,
    authMethod: req.authMethod,
    installId: req.get(INSTALL_ID_HEADER),
    ifMatch: req.get(IF_MATCH_HEADER),
    userAgent: (req.get(USER_AGENT_HEADER) || '').slice(0, MAX_USER_AGENT_LENGTH) || null,
    ip: req.ip || 'unknown',
  };
}

module.exports = { actorFrom, MAX_USER_AGENT_LENGTH };
