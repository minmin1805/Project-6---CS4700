//these are the libs and variables that i use
const fs = require('fs');
const dgram = require('dgram');
const dnsPacket = require('dns-packet');

let ttlGiven = null;
let originName = null;
let zoneFileMap = new Map();
let nameExistsMap = new Map();

let mainSocket = null;

let globalRootIp = null;
const otherServerPort = 60053;

let cacheTTMap = new Map();

//helper function to get the params in th   
function getParamsHelper(params) {
    let port = null;
    let ipRoot = null;
    let givenZoneFile = null;

    //given port the get it if not then set to 0
    if(params[0] == '--port') {
        port = Number(params[1]);
    }
    else {
        port = 0;
    }

    //the last 2 params from the back are zonefile and root ip
    givenZoneFile = params[params.length - 1];
    ipRoot = params[params.length - 2];
    
    return { port, ipRoot, givenZoneFile };
}

//helper function to construct a soa record
function soaHelper(soaExtract) {

    //get out all of the neede info
    const name = originName;
    const mname = soaExtract.mname;
    const rname = soaExtract.rname;
    const minimum = Number(soaExtract.minimum);
    const serial = Number(soaExtract.serial);
    const retry = Number(soaExtract.retry);
    const refresh = Number(soaExtract.refresh);
    const expire = Number(soaExtract.expire);

    const soaObject = {
        name: name,
        type: "SOA",
        ttl: ttlGiven,
        data: 
        {
            
            mname: mname,
            rname: rname,
            serial: serial,
            retry: retry,
            refresh: refresh,
            expire: expire,
            minimum: minimum

        }
    }
    return soaObject;
}

//helper function to construct a ns record
function nsHelper(givenNSs) {
    let resultList = [];

    //loop through all of the given ns record
    for(const eachNS of givenNSs) {
        let name = eachNS.name;
        // if @ then it is the origin name
        if(name == "@") {
            name = originName;
        }
        // if not @ then it is the origin name + the given name
        else {
            name += "." + originName;
        }
        //get out the host name
        let hostName = eachNS.host;
        //add a dot to the end it it does not have
        if(hostName[hostName.length - 1] !== ".") {
            hostName += "." + originName;
        }
        const NSObject = {
            name: name,
            type: "NS",
            ttl: ttlGiven,
            data: hostName
        }
        resultList.push(NSObject);
    }
    return resultList;
}

//helper function to construct a a record
function aHelper(givenAs) {
    let resultList = [];
    for(const eachA of givenAs) {
        //if @ then it is the origin name
        let name = eachA.name;
        if(name == "@") {
            name = originName;
        }
        //else then it + "." + origin name
        else {
            name += "." + originName;
        }
        const AObject = {
            name: name,
            type: "A",
            ttl: ttlGiven,
            data: eachA.ip
        }
        resultList.push(AObject);
    }
    return resultList;
}

//helper function to construct a cname record
function cnameHelper(givenCNames) {
    let resultList = [];
    for(const eachCName of givenCNames) {
        //if @ then it is the origin name
        let name = eachCName.name;
        if(name == "@") {
            name = originName;
        }
        //else then it + "." + origin name
        else {
            name += "." + originName;
        }
        let switchedName = eachCName.alias;
        if(switchedName[switchedName.length - 1] !== ".") {
            //name is itself + "." + origin name
            switchedName += "." + originName;
        }
        const CNameObject = {
            name: name,
            type: "CNAME",
            ttl: ttlGiven,
            data: switchedName
        }
        resultList.push(CNameObject);
    }
    return resultList;
}

//helper function to construct a mx record
function mxHelper(givenMXs) {
    let resultList = [];
    for(const eachMX of givenMXs) {
        //if @ then it is the origin name
        let name = eachMX.name;
        if(name == "@") {
            name = originName;
        }
        //else then it + "." + origin name
        else {
            name += "." + originName;
        }
        //get out the host name
        let hostName = eachMX.host;
        if(hostName[hostName.length - 1] !== ".") {
            hostName += "." + originName;
        }
        const MXObject = {
            name: name,
            type: "MX",
            ttl: ttlGiven,
            data: 
            {
                 preference: eachMX.preference,
                exchange: hostName
            }
        }
        resultList.push(MXObject);
    }
    return resultList;
}

//helper function to construct a txt record
function txtHelper(givenTxts) {
    let resultList = [];
    for(const eachTxt of givenTxts) {
        let name = eachTxt.name;

        //if @ then it is the origin name
        if(name == "@") {
            name = originName;
        }
        //else then it + "." + origin name
        else {
            name += "." + originName;
        }
        //get out the text
        const text = eachTxt.txt.slice(1, eachTxt.txt.length - 1);
        const TxtObject = {
            name: name,
            type: "TXT",
            ttl: ttlGiven,
            data: Buffer.from(text)
        }
        resultList.push(TxtObject);
    }
    return resultList;
}

//helper function to add a record to the map
function addToMapHelper(record) {
    const key = record.name + "|" + record.type;
    
    //if the map does not have it then add it
    if(!zoneFileMap.has(key)) {
        zoneFileMap.set(key, []);
    }
    //exist already then push it to the map
    zoneFileMap.get(key).push(record);
    nameExistsMap.set(record.name, true);
}

//helper function to process the zone file
async function processZoneFile(givenZoneFile) {
    //this module will help to parse the zone file
    const zfHelper = await import("dns-zonefile");
    const processedZF = zfHelper.parse(fs.readFileSync(givenZoneFile, "utf8"));

    //get out the origin name
    const originExtract = processedZF["$origin"];
    //get out the ttl
    ttlGiven = Number(processedZF["$ttl"]);
    const soaExtract = processedZF["soa"];

    originName = originExtract;

    //construct all of the needed info (soa, ns, a, cname, txt, mx)
    const processedSoa = soaHelper(soaExtract);

    const processedNS = nsHelper(processedZF["ns"]);

    const processedA = aHelper(processedZF["a"]);
    const processedCName = cnameHelper(processedZF["cname"]);
    const processedTxt = txtHelper(processedZF["txt"]);
    const processedMXs = mxHelper(processedZF["mx"]);

    addToMapHelper(processedSoa);

    //for each attribute, add their record to the map
    for(const eachNS of processedNS) {
        addToMapHelper(eachNS);
    }
    for(const eachA of processedA) {
        addToMapHelper(eachA);
    }
    for(const eachCName of processedCName) {
        addToMapHelper(eachCName);
    }
    for(const eachMX of processedMXs) {
        addToMapHelper(eachMX);
    }
    for(const eachTxt of processedTxt) {
        addToMapHelper(eachTxt);
    }
}

//helper function to add a dot to the name
function addDotToNameHelper(questions) {
    let resultList = [];
    for(const eachQuestion of questions) {

        const questionObject = {
            //add the dot to the name
            name: fixNameHelper(eachQuestion.name),
            type: eachQuestion.type
        }
        resultList.push(questionObject);
    }

    return resultList;
}

//helper function to fix the name
function fixNameHelper(name) {
    let fixedName = name.toLowerCase();
    
    if(fixedName[fixedName.length - 1] !== ".") {
        //add the dot to the name
        fixedName += ".";
    }
    return fixedName;
}

//helper function to construct the records
function recordsHelper(records) {

    let resultList = [];
    for(const eachRecord of records) {
        //if this is an opt record then skip it
        if(eachRecord.type === "OPT") {
            continue;
        }

        let data = eachRecord.data;
        //if it is either ns or cname then fix the name
        if(eachRecord.type === "NS" || eachRecord.type === "CNAME") {
            data = fixNameHelper(eachRecord.data);
        }
        //if it is mx then the data field has a preference and exchange 
        else if(eachRecord.type === "MX") {
            data = 
            {
                preference: eachRecord.data.preference,
                exchange: fixNameHelper(eachRecord.data.exchange)
            }

        }

        const recordObject = {
            name: fixNameHelper(eachRecord.name),
            type: eachRecord.type,
            ttl: eachRecord.ttl,
             data: data
        }
        resultList.push(recordObject);
    }
    return resultList;
}

//this is helper function to convert the received packet to my custom packet
function convertReceivedPacket(data) {

    //get all of the flags
    let qr = null;
    if(data.flag_qr == true) {
        qr = 1;

    }
    else {
        qr = 0;
    }
    let aa = null;
    if(data.flag_aa == true) {
        aa = 1;
    }
    else {
        aa = 0;
    }
    let tc = null;
    if(data.flag_tc == true) {
        tc = 1;

    }
    else {
        tc = 0;
    }
    let rd = null;
    if(data.flag_rd == true) {
        rd = 1;
    }
    else {
        rd = 0;
    }
    let ra = null;
    if(data.flag_ra == true) {
        ra = 1;
    }
    else {
        ra = 0;
    }
    let rcode = null;

    if(data.rcode == "NOERROR") {
        rcode = 0;
    }
    else if(data.rcode == "SERVFAIL") {
        rcode = 2;
    }
    else if(data.rcode == "NXDOMAIN") {
        rcode = 3;
    }

    else {
        rcode = 5;
    }

    
    const updatedQuestions = addDotToNameHelper(data.questions);

    //construct records for answer, authority and additional
    const updatedAnswers = recordsHelper(data.answers);
    const updatedAuthority = recordsHelper(data.authorities);
    const updatedAdditional = recordsHelper(data.additionals);
    

    //this is my custom packet
    let updatedPacket =  {
        id: data.id,
        qr: qr,
        aa: aa,
        tc: tc,
        rd: rd,
        ra: ra,
        opcode: 0,
        rcode: rcode,
        questions: updatedQuestions,
        answers: updatedAnswers,
        authority: updatedAuthority,
        additional: updatedAdditional

    }
    return updatedPacket;
}


//this is helper function to construct the question packet
function questionPacketHelper(name, type) {

    //calculate random id for it
    const randomId = Math.floor(Math.random() * 65536);


    //all of the flags are 0
    const questionPacket = {
        id: randomId,
        qr: 0,
        aa: 0,
        tc: 0,
        rd: 0,
        ra: 0,
        opcode: 0,
        rcode: 0,
        questions: [ { name: name, type: type } ],
        answers: [],
        additional: [],
        authority: []

    }

    return questionPacket;
}

//this is helper function to search the round (this can go deep into many rounds)
async function searchRoundHelper(questionName, questionType) {
    let currentIp = globalRootIp;
    let currentZone = null;

    for(let currentTry = 0; currentTry < 10; currentTry++) {
        //contact other server and get result from them (for current question)
        let currentReply = await loopOtherServer(currentIp, questionName, questionType);

            if(currentReply === null) {
            return null;

        }

        //apply the baliwick filter
        bailiwickHelper(currentReply, currentZone);

        if(currentReply.answers.length !== 0) {
            return currentReply;
        }
        else {
            if(currentReply.authority.length == 0) {
                return currentReply;
            }
            else {
                const authorityRds = currentReply.authority;
                const additionalRds = currentReply.additional;

                //NS check, must have this for case when client ask for ns of a name 
                // and the server replies with that same name's ns record but in authority 
                if(questionType == "NS") {
                    const matchtNameArray = [];

                    for(const eachAuthorityRd of authorityRds) {
                        if(eachAuthorityRd.type !== "NS") {
                            continue;
                        }

                        else {
                            if(eachAuthorityRd.name === questionName) {
                                matchtNameArray.push(eachAuthorityRd);
                            }

                        }
                    }
                    //if there are records then we can return it
                    if(matchtNameArray.length !== 0) {
                        currentReply.answers = matchtNameArray;
                        currentReply.authority = [];
                        return currentReply;
                    }
                    else {
                        return null;
                    }
                    
                }

                let foundNextIp = false;
                let foundNs = false;

                //loop through all of the authority records (must have this because the answer is empty and the 
                // reply only says who to ask next, like the ns in authority is the server and the coresponding ip is in additional)
                for(const eachAuthorityRd of authorityRds) {

                    const currentType = eachAuthorityRd.type;
                    //if it is not an ns record then skip it
                    if(currentType !== "NS") {
                        continue;
                    }
                    foundNs = true;

                    const differentName = eachAuthorityRd.data;


                    //loop through additiona records to find the ip
                    for(const eachAdditionalRd of additionalRds) {
                        //skip if not A record
                        if(eachAdditionalRd.type !== "A") {
                            continue;
                        }
                        //name not same then also skip
                        if(eachAdditionalRd.name !== differentName) {
                            continue;
                        }
                        else {
                            const nextIp = eachAdditionalRd.data;
                            currentIp = nextIp;
                            currentZone = eachAuthorityRd.name;
                            foundNextIp = true;
                            break;
                        }
                    }
                    if(foundNextIp) {
                        break;
                    }
                }
                if(foundNextIp === false) {
                    if(foundNs) {
                        return null;
                    }
                    return currentReply;
                }
            }
        }


    }
    return null;
}

//helper function to apply the baliwick filter
function bailiwickHelper(currentReply, rootName) {

    const filteredAnswers = [];
    const filteredAuthority = [];
    const filteredAdditional = [];
    

    //loop through answers and apply the filter
    if(currentReply.answers.length !== 0) {
        for(const eachAnswer of currentReply.answers) {


            //if 2 names matche exactly then add it
            if(eachAnswer.name == rootName) {
                filteredAnswers.push(eachAnswer);
            }

            //if it ends with the root name then add it
            else if(eachAnswer.name.endsWith("." + rootName)) {
                filteredAnswers.push(eachAnswer);
            }
            //if root is null then we can push anything
            else if(rootName == null) {
                filteredAnswers.push(eachAnswer);
            }

            else {
                continue;
            }
        }
    }

    //loop through authority and apply the filter
    if(currentReply.authority.length !== 0) {
        for(const eachAuthority of currentReply.authority) {

            //if 2 names matche exactly then add it
            if(eachAuthority.name == rootName) {
                filteredAuthority.push(eachAuthority);
            }


            //if it ends with the root name then add it
            else if(eachAuthority.name.endsWith("." + rootName)) {
                filteredAuthority.push(eachAuthority);
            }
            //if root is null then we can push anything
            else if(rootName == null) {
                filteredAuthority.push(eachAuthority);
            }
            else {
                continue;
            }
        }

    }

    //loop through additional and apply the filter
    if(currentReply.additional.length !== 0) {

        for(const eachAdditional of currentReply.additional) {

            //if 2 names matche exactly then add it
            if(eachAdditional.name == rootName) {
                filteredAdditional.push(eachAdditional);
            }
            //if it ends with the root name then add it
            else if(eachAdditional.name.endsWith("." + rootName)) {
                filteredAdditional.push(eachAdditional);
            }

            //if root is null then we can push anything
            else if(rootName == null) {
                filteredAdditional.push(eachAdditional);
            }

            else {
                continue;
            }
        }
    }
    currentReply.answers = filteredAnswers;
    currentReply.authority = filteredAuthority;
    currentReply.additional = filteredAdditional;
    return currentReply;
}

//helper function to check the cache
function checkCacheHelper(key) {

    //if have this key and calculate the ttl again
    if(cacheTTMap.has(key)) {
        const cacheRecord = cacheTTMap.get(key);
        const currentTime = Date.now();

        //if the time is still safe then recalculate the ttl
        if(currentTime < cacheRecord.livedTime) {
            let timeDiff = cacheRecord.livedTime - currentTime;
            let timeAsSec = Math.floor(timeDiff / 1000);


            if(timeAsSec < 1) {  
                timeAsSec = 1;
            }
            const cachedAnswers = [];

            //assign the new ttl to the answers
            for(const eachAnswer of cacheRecord.answers) {
                cachedAnswers.push({ 
                    name: eachAnswer.name, 
                    type: eachAnswer.type, 
                    ttl: timeAsSec, data: 
                    eachAnswer.data });
            }
            return { 
                answers: cachedAnswers, 
                rcode: cacheRecord.rcode, 
                authority: cacheRecord.authority, 
                additional: cacheRecord.additional 

            };

        }
        else {
            cacheTTMap.delete(key);
            return;
        }

    }
}

//helper function to recurse the question
async function recurseHelper(questionName, questionType) {
    
    let currentName = questionName;
    let answerList = [];
    let lastReply = null;

    //check if cacheTTLMap has the record
    const searchedKey = questionName + "|" + questionType;
    const cachedReply = checkCacheHelper(searchedKey);
    if(cachedReply) {
        return cachedReply;
    }

    //loop through 10 rounds
    for(let currentRound = 0; currentRound < 10; currentRound++) {
        //search the round
        const currentReply = await searchRoundHelper(currentName, questionType);
        //if null then return null
        if(currentReply === null) {
            return null;
        }
        lastReply = currentReply;


        //add answers to answer list
        for(const eachAnswer of currentReply.answers) {
            answerList.push(eachAnswer);
        }

        if(currentReply.answers.length === 0) {
            break;
        }

        //case where client ask for A record and then next round it retuns a CNAME record so keep searching
        const lastAnswer = currentReply.answers[currentReply.answers.length - 1];
        if(lastAnswer.type == "CNAME" && questionType !== "CNAME") {
            currentName = lastAnswer.data;
        }
        else {
            break;
        }
    }

    lastReply.answers = answerList;
    
    if(lastReply.rcode === 0 && answerList.length !== 0) {
        //find the smallest ttl
        let smallestTime = Number.MAX_SAFE_INTEGER;

        for(let i = 0; i < answerList.length; i++) {
            const currentAns = answerList[i];
            if(currentAns.ttl < smallestTime) {
                smallestTime = currentAns.ttl;
                
            }
        }

        //convert to millisecond
        const timeAsMilli = smallestTime * 1000;
        
        const cacheObj = {
            answers: answerList,
            authority: lastReply.authority,
            additional: lastReply.additional,
            rcode: lastReply.rcode,
            livedTime: Date.now() + timeAsMilli
        }

        cacheTTMap.set(searchedKey, cacheObj);
        
    }

    return lastReply;
}

//helper function to loop on other server
async function  loopOtherServer(otherServerIp, questionName, questionType) {

    //keep trying 10 times
    for(let currentTry = 0; currentTry < 10; currentTry++) {
        
        const response = await contactOtherServer(otherServerIp, questionName, questionType);

        //if in these 10 times we get answer then return it
        if(response !== null) {
            return response;
        }
    }
    return null;
}

//helper function to contact other server
function contactOtherServer(otherServerIp, name, type) {
    return new Promise((resolve, reject) => {
        //create socket for the server
        const otherSocket = dgram.createSocket("udp4");

        let assignedId = null;

        let doneOrNot = false;
        let timer = null;

        //this will be called when we get the answer
        const finishHelper = (result) => {
            if(doneOrNot) {
                return;
            }
            doneOrNot = true;
            clearTimeout(timer);
            otherSocket.close();

            resolve(result);
        };

        //listen for messages from the server
        otherSocket.on("message", (data, remote) => {
            try {
                if(remote.address !== otherServerIp || remote.port !== otherServerPort) {
                    return;
                }
                //this lib is being used to decode the packet
                const decodedPacket = dnsPacket.decode(data);

                //convert the received packet to my custom packet
                const processedPacket = convertReceivedPacket(decodedPacket);


                if(processedPacket.id !== assignedId) {
                    return;
                }

                //if not a response packet then skip
                if(processedPacket.qr !== 1) {
                    return;
                }
                const questionName = processedPacket.questions[0].name;
                const questionType = processedPacket.questions[0].type;

                //if the question name or its type is not the same as the one we sent then skip
                if(questionName !== name || questionType !== type) {
                    return;
                }

                //if tc is 1 then
                if(processedPacket.tc == 1) {
                    finishHelper(null);
                }
                //if tc is 0 then call the finish helper
                else {
                    finishHelper(processedPacket);
                }
            }

            catch (error) {
                return;
            }
        });

        otherSocket.on("error", (error) => {
            finishHelper(null);
        });

        //construct the question packet
        const questionPacket = questionPacketHelper(name, type);
        assignedId = questionPacket.id;
        //encode the flags
        const questionBytes = encodePacketHelper(questionPacket);

        timer = setTimeout(() => {
            finishHelper(null);
        }, 1500);

        //send the question packet
        otherSocket.send(questionBytes, otherServerPort, otherServerIp);
    });
}

//helper function to process the packet
async function processPacketHelper(data) {

    //convert the received packet to my custom packet
    const updatedPacket = convertReceivedPacket(data);
    
    const updatedQuestions = updatedPacket.questions;

    updatedPacket.qr = 1;
    updatedPacket.ra = 1;

    const firstQuestion = updatedQuestions[0];
    let originWithDot = "." + originName;
    const key = firstQuestion.name + "|" + firstQuestion.type;

    //check if it is an A record
    if(firstQuestion.type == "A") {
        
        //its name must equals the @ name or ends with the origin name + dot
        if(firstQuestion.name === originName || firstQuestion.name.endsWith(originWithDot)) {

            //search if it has a cname record
            if(zoneFileMap.has(firstQuestion.name + "|" + "CNAME")) {
                //get the cname record
                const cnameRecord = zoneFileMap.get(firstQuestion.name + "|" + "CNAME")[0];
                updatedPacket.aa = 1;
                updatedPacket.answers.push(cnameRecord);

                //check if record ends with the origin name + dot and has an A record
                if(cnameRecord.data.endsWith(originWithDot) && zoneFileMap.has(cnameRecord.data + "|" + "A")) {
                    for(const eachRecord of zoneFileMap.get(cnameRecord.data + "|" + "A")) {
                        updatedPacket.answers.push(eachRecord);
                    }
                }
            }
        }
    }


    //if name does not match then this part will be used to check if we can recurse
    if(firstQuestion.name !== originName && !firstQuestion.name.endsWith(originWithDot)) {

        //test for recursion
        let recurseResult = null;
        if(updatedPacket.rd === 1) {
            recurseResult = await recurseHelper(firstQuestion.name, firstQuestion.type);
        }
        if(recurseResult === null) {
        updatedPacket.rcode = 2;

        }

        //update packet with recurse result + update flags
        else {
            updatedPacket.answers = recurseResult.answers;
            updatedPacket.additional = recurseResult.additional;
            updatedPacket.authority = recurseResult.authority;
            updatedPacket.aa = 0;
            updatedPacket.rcode = recurseResult.rcode;
        }
    }

    //check if the key is in the zone file map
    else if(zoneFileMap.has(key)) {
        
        updatedPacket.aa = 1
        //aa is 1 so we are the authority so we can put all record with this name + type
        for(const eachRecord of zoneFileMap.get(key)) {
            updatedPacket.answers.push(eachRecord);
        }
        //ns case: then put the A record of each ns in additional
        if(firstQuestion.type == "NS") {
            for(const eachRecord of zoneFileMap.get(key)) {
                const aRecords = zoneFileMap.get(eachRecord.data + "|" + "A");
                    for(const eachARecord of aRecords) {
                        updatedPacket.additional.push(eachARecord);
                    }
            }
            
            if(firstQuestion.name !== originName) {
                updatedPacket.authority = updatedPacket.answers;
                updatedPacket.answers = [];
            }
        }
    }


    //the name is in our zone no record for the type. check the nameExistsMap if also no record then set rcode to 3
    else {
        updatedPacket.aa = 1;

        if(updatedPacket.answers.length === 0 && !nameExistsMap.has(firstQuestion.name)) {
            updatedPacket.rcode = 3;
        }

    }
    return updatedPacket;

}

//turn my packet object into the bytes that i can send
function encodePacketHelper(packet) {
    let flags = 0;
    let rcodeBits = packet.rcode;
    let aaBits = packet.aa;

    if(packet.aa === 1) {
        // this lib's AUTHORITATIVE_ANSWER is the bit for aa
        aaBits = dnsPacket.AUTHORITATIVE_ANSWER;
    }

    let rdBits = packet.rd;
    if(packet.rd === 1) {
        // this lib's RECURSION_DESIRED is the bit for rd
        rdBits = dnsPacket.RECURSION_DESIRED;
    }
    let raBits = packet.ra;
    if(packet.ra === 1) {
        // this lib's RECURSION_AVAILABLE is the bit for ra
        raBits = dnsPacket.RECURSION_AVAILABLE;
    }
    
    //combine the bits
    flags = rcodeBits + aaBits + rdBits + raBits;

    let packetType = null;
    if(packet.qr === 0) {
        packetType = "query";

    }

    else {
        packetType = "response";
    }

    return dnsPacket.encode({
        id: packet.id,
        type: packetType,
        flags: flags,
        questions: packet.questions,
        answers: packet.answers,
        additionals: packet.additional,
        authorities: packet.authority
    });
}

//this is function to set the rcode to 5
function rcodeHelper(packet) {
    packet.qr = 1;
    packet.rcode = 5;
    packet.ra = 1;
    return packet;
}

//this is function to set the rcode to 2
function setServfailHelper(packet) {
    packet.qr = 1;
    packet.rcode = 2;
    packet.ra = 1;
    return packet;
}


//this is function to handle the message when client send a request
async function handleMessageHelper(data, remote) {

    let decodedPacket = null;
    try {
        //decode the packet
        decodedPacket = dnsPacket.decode(data);

        //check if the client is not the local server
        if(remote.address !== "127.0.0.1") {

            //convert the received packet to my custom packet
            const processedPacket = convertReceivedPacket(decodedPacket);

            //set the rcode to 5 and then send it
            const changedRcode = rcodeHelper(processedPacket);
            mainSocket.send(encodePacketHelper(changedRcode), remote.port, remote.address);
            return;

        }

        //if type is response then skip
        if(decodedPacket.type === "response") {
            return;
        }

        //if number of questions is 0 then skip
        if(decodedPacket.questions.length === 0) {
            return;
        }

        //if number of questions more than 1 then change rcode to 2 and send it
        const questionLenth = decodedPacket.questions.length;
        if(questionLenth > 1) {
            const processedPacket = convertReceivedPacket(decodedPacket);
            const setServfail = setServfailHelper(processedPacket);

            mainSocket.send(encodePacketHelper(setServfail), remote.port, remote.address);
            return;
        }

        //process the packet (does not meet upper cases)
        const processedPacket = await processPacketHelper(decodedPacket);
        const encodedPacket = encodePacketHelper(processedPacket);

        mainSocket.send(encodedPacket, remote.port, remote.address);
    }
    catch (error) {
        console.error(error);
    }
}


//this is the main function which runs when we run the file
async function main() {

    //get the params from the command line
    const params = process.argv.slice(2);
    const { port, ipRoot, givenZoneFile } = getParamsHelper(params);

    globalRootIp = ipRoot;

    //process the given zonefile from command line
    await processZoneFile(givenZoneFile);

    //create socket + listen on it
    mainSocket = dgram.createSocket("udp4");
    mainSocket.on("message", async (data, remote) => {

        handleMessageHelper(data, remote);
    });

    //print the message when it is bind
    mainSocket.bind(port, "127.0.0.1", () => {
        console.log("Bound to port " + mainSocket.address().port);
    });
    

}

main();
