# Project-6---CS4700

## My High-Level Approach
- When the program runs, the main function is the first thing executed. Then, the parameters are retrieved from the command line using `getParamsHelper`.
- After obtaining the zonefile, it is parsed using the `dns-zonefile` library, and I add the obtained records, such as `A`, `cname`, `ns`..., to a map for easier retrieval later.
- Then, I create a socket to listen, and whenever a client sends a request, the `handleMessageHelper` function is triggered.
- This function decodes the request and passes it to the `processPacketHelper` function, which converts it into a custom packet and processes it. The `processPacketHelper` function includes conditions to handle various scenarios, such as using the zonefile map to respond or recursing to another server to find the answer (this function is a bit messy because I didn't plan the steps very carefully before coding). And after obtaining the answer, it will be returned to the client via `mainSocket.send`.

## Challenges that I had
I found that the most difficult challenge I encountered was having to perform recursion and send requests to other servers to find the answer for the client. I didn't think it would be so complicated, and there were many cases and conditions I hadn't anticipated and had to consider beforehand. For example, when I ran the code, I discovered that test 11 didn't pass, and when examining it, I found that for an NS question, if the referral was the answer, I would answer it immediately. However, my previous code took this referral and then contacted the next server to find the answer.

## List of Properties/Features
- I use the "dns-zonefile" library to help parse the given zonefile on the command line.
- I use helper functions to help with recursion when contacting other servers and going deeper to find the final answer.
- I also implement a timeout for a server I need to contact (after 1.5 seconds). I do this because, sometimes during testing, if the other server doesn't respond, the whole program freezes and waits for that server indefinitely.
- I use the Bailiwick to add a filter to each reply to pass test 17.
- I use helper functions to check and assign REFUSED to non-local clients and SERVFAIL when there are multiple questions.

# How I Tested My Code
- I follow the implementation strategy of the project description, and I find it a useful resource because it gives me a structure I can anchor my code to. And every time I complete a step, I'll run test cases to see which tests fail. When a test fails, I'll look at the log comparing the expected answer with the actual answer and deduce the reason for the bug. Then I'll create additional conditions and helper functions to support the requirements. This is how I maintain the process throughout the project until all tests pass.
